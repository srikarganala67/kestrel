import { useEffect, useRef, useState } from 'react';
import { ArrowRight, PlayCircle, Radar, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import type { ScreeningStats } from '../types/orbital';

interface GetStartedScreenProps {
  catalogCount: number;
  criticalCount: number;
  validationPassed: number;
  validationTotal: number;
  screeningStats: ScreeningStats;
  dataSourceLabel: string;
  onLaunch: () => void;
  onReplayDemo: () => void;
}

/**
 * Full-viewport MotionSites-inspired Get Started launch screen floating directly
 * over the live photorealistic 3D Earth canvas. Pairs Agent Wave's editorial
 * dark typography & bottom 3-stat rhythm with AXON's subtle cursor-stirred
 * orbital particle field (disabled automatically under prefers-reduced-motion).
 */
export function GetStartedScreen({
  catalogCount,
  criticalCount,
  validationPassed,
  validationTotal,
  screeningStats,
  dataSourceLabel,
  onLaunch,
  onReplayDemo,
}: GetStartedScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [liveClock, setLiveClock] = useState(() => new Date().toISOString().slice(11, 19) + ' UTC');

  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveClock(new Date().toISOString().slice(11, 19) + ' UTC');
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Lightweight AXON-inspired cursor-stirred orbital dust field
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const touchOnly = window.matchMedia?.('(hover: none)').matches;
    if (reduced || touchOnly) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = (canvas.width = window.innerWidth);
    let h = (canvas.height = window.innerHeight);
    const pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };

    const count = Math.min(110, Math.round((w * h) / 14500));
    const particles = Array.from({ length: count }, (_, i) => {
      const band = i / Math.max(1, count);
      const homeX = w * (0.28 + Math.random() * 0.72);
      const homeY = h * (0.08 + band * 0.84 + (Math.random() - 0.5) * 0.14);
      return {
        x: homeX,
        y: homeY,
        homeX,
        homeY,
        vx: 0,
        vy: 0,
        r: Math.random() < 0.18 ? 1.7 : 1.0 + Math.random() * 0.55,
        hue: Math.random() < 0.24 ? '108, 180, 232' : Math.random() < 0.12 ? '66, 197, 177' : '238, 240, 244',
        alpha: 0.18 + Math.random() * 0.34,
      };
    });

    const onResize = () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
      for (const p of particles) {
        p.homeX = w * (0.28 + Math.random() * 0.72);
        p.homeY = h * (0.08 + Math.random() * 0.84);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (pointer.active) {
        pointer.vx = e.clientX - pointer.x;
        pointer.vy = e.clientY - pointer.y;
      }
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onLeave = () => {
      pointer.active = false;
      pointer.x = -9999;
      pointer.y = -9999;
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);

    let raf = 0;
    let tick = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      tick += 0.008;
      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        // Gentle orbital sway around home coordinate
        const tx = p.homeX + Math.sin(tick + p.homeY * 0.008) * 14;
        const ty = p.homeY + Math.cos(tick * 0.8 + p.homeX * 0.006) * 8;

        // Cursor deflection swirl (AXON-inspired tactile feedback)
        const dx = p.x - pointer.x;
        const dy = p.y - pointer.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 190 * 190 && d2 > 1) {
          const d = Math.sqrt(d2);
          const f = (1 - d / 190) * 1.15;
          p.vx += (dx / d) * f + pointer.vx * f * 0.08;
          p.vy += (dy / d) * f + pointer.vy * f * 0.08;
        }

        p.vx += (tx - p.x) * 0.025;
        p.vy += (ty - p.y) * 0.025;
        p.vx *= 0.88;
        p.vy *= 0.88;
        p.x += p.vx;
        p.y += p.vy;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.fill();
      }
      pointer.vx *= 0.65;
      pointer.vy *= 0.65;
    };
    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  const shellPct =
    screeningStats.totalPairs > 0
      ? Math.round((screeningStats.shellFilteredPairs / screeningStats.totalPairs) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-between overflow-hidden"
      role="region"
      aria-label="Welcome to Kestrel SSA"
    >
      {/* Left/bottom directional scrim keeps live 3D Earth vivid on center-right while ensuring crisp 10:1+ text contrast */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(96deg, rgba(6,7,10,0.92) 0%, rgba(6,7,10,0.72) 38%, rgba(6,7,10,0.18) 68%, rgba(6,7,10,0.14) 100%), linear-gradient(180deg, rgba(6,7,10,0.52) 0%, rgba(6,7,10,0) 24%, rgba(6,7,10,0) 70%, rgba(6,7,10,0.88) 100%)',
        }}
        aria-hidden="true"
      />

      {/* Interactive cursor-stirred orbital particle field */}
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" />

      {/* Subtle aerospace viewport corner reticles */}
      <div className="pointer-events-none fixed top-4 left-4 h-4 w-4 border-t border-l border-[rgba(238,240,244,0.16)]" aria-hidden="true" />
      <div className="pointer-events-none fixed top-4 right-4 h-4 w-4 border-t border-r border-[rgba(238,240,244,0.16)]" aria-hidden="true" />
      <div className="pointer-events-none fixed bottom-4 left-4 h-4 w-4 border-b border-l border-[rgba(238,240,244,0.16)]" aria-hidden="true" />
      <div className="pointer-events-none fixed bottom-4 right-4 h-4 w-4 border-b border-r border-[rgba(238,240,244,0.16)]" aria-hidden="true" />

      {/* Header */}
      <header className="appear appear--down relative z-10 flex items-center justify-between gap-4 px-6 pt-5 sm:px-10 sm:pt-7 lg:px-14">
        <div className="flex items-center gap-2.5">
          <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] shrink-0" fill="none" aria-hidden="true">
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
          <span className="text-[16px] font-medium tracking-[-0.02em] text-[#eef0f4]">
            Kestrel <span className="font-normal text-[#8e94a2]">SSA</span>
          </span>
        </div>

        <div className="hidden items-center gap-2.5 rounded-full liquid-pill px-3.5 py-1.5 text-[12px] text-[#c8ccd6] sm:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4cc38a]" aria-hidden="true" />
          <span className="font-mono text-[11.5px] tabular-nums">{dataSourceLabel}</span>
          <span className="h-3 w-px bg-[rgba(238,240,244,0.14)]" aria-hidden="true" />
          <span className="font-mono text-[11.5px] text-[#a0a5b1] tabular-nums">{liveClock}</span>
          <span className="h-3 w-px bg-[rgba(238,240,244,0.14)]" aria-hidden="true" />
          <span className="text-[#9a9fac]">Offline ready</span>
        </div>
      </header>

      {/* Main editorial hero anchored left-center so Earth dominates the right */}
      <div className="relative z-10 px-6 pb-4 sm:px-10 lg:px-14">
        <div className="max-w-[660px]">
          <div
            className="appear appear--scale mb-5 inline-flex items-center gap-2 rounded-[6px] border border-[rgba(238,240,244,0.14)] px-3 py-1.5 text-[12px] text-[#d2d6df]"
            style={{
              background: 'linear-gradient(90deg, rgba(125,130,142,0.22) 0%, rgba(28,31,38,0.65) 60%, rgba(10,11,15,0.75) 100%)',
              ['--d' as string]: '60ms',
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#6cb4e8]" aria-hidden="true" />
            <span>Autonomous space-traffic &amp; debris avoidance</span>
          </div>

          <h1
            className="text-[clamp(40px,6.2vw,76px)] font-medium leading-[1.03] tracking-[-0.045em] text-[#f5f6f9]"
            style={{ textShadow: '0 14px 36px rgba(0,0,0,0.45)' }}
          >
            <span className="block overflow-hidden pb-[0.06em]">
              <span className="appear appear--soft block" style={{ ['--d' as string]: '120ms' }}>
                Predict the pass.
              </span>
            </span>
            <span className="block overflow-hidden pb-[0.08em]">
              <span className="appear appear--soft block" style={{ ['--d' as string]: '220ms' }}>
                Clear the{' '}
                <em className="font-normal italic text-[#a4aab8]" style={{ letterSpacing: '-0.03em' }}>
                  corridor.
                </em>
              </span>
            </span>
          </h1>

          <p
            className="appear appear--soft mt-5 max-w-[490px] text-[15px] leading-[1.58] tracking-[-0.01em] text-[#a7adb9] sm:text-[16.5px]"
            style={{ ['--d' as string]: '300ms' }}
          >
            Screen real CelesTrak TLE and CCSDS OMM catalogs with SGP4, quantify collision probability on the encounter B-plane, and compute fuel-optimal burns verified against the full catalog.
          </p>

          <div
            className="appear appear--soft mt-7 flex flex-wrap items-center gap-3"
            style={{ ['--d' as string]: '380ms' }}
          >
            <button
              type="button"
              onClick={onLaunch}
              className="btn-primary-light inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[8px] px-6 text-[14px] font-medium"
            >
              Get started
              <ArrowRight className="cta-arrow h-4 w-4" strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onReplayDemo}
              className="liquid-pill inline-flex h-[44px] cursor-pointer items-center justify-center gap-2 rounded-[8px] px-5 text-[13.5px] font-medium text-[#eef0f4] transition-colors hover:bg-[rgba(238,240,244,0.1)]"
            >
              <PlayCircle className="h-4 w-4 text-[#78bce6]" strokeWidth={1.6} aria-hidden="true" />
              Watch close approach
            </button>
          </div>
        </div>
      </div>

      {/* Bottom edge-to-edge 3-stat strip (exact Agent Wave rhythm — 100% live-computed) */}
      <footer
        className="appear appear--soft relative z-10 flex flex-col gap-3 border-t border-[rgba(238,240,244,0.08)] bg-[rgba(7,8,10,0.45)] px-6 py-5 backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-10 lg:px-14"
        style={{ ['--d' as string]: '460ms' }}
      >
        <div className="flex items-center gap-3 text-[13px] text-[#d8dce5]">
          <Radar className="h-[18px] w-[18px] shrink-0 text-[#80c4ef]" strokeWidth={1.6} aria-hidden="true" />
          <span className="tabular-nums">
            <strong className="font-mono font-medium text-[#eef0f4]">{catalogCount}</strong> tracked objects
            <span className="ml-2 hidden text-[#7d828e] md:inline">· {shellPct}% shell-filtered in {screeningStats.elapsedMs} ms</span>
          </span>
        </div>

        <div className="flex items-center gap-3 text-[13px] text-[#d8dce5]">
          <SlidersHorizontal className="h-[18px] w-[18px] shrink-0 text-[#e55358]" strokeWidth={1.6} aria-hidden="true" />
          <span className="tabular-nums">
            <strong className="font-mono font-medium text-[#eef0f4]">{criticalCount}</strong> critical alerts
            <span className="ml-2 hidden text-[#7d828e] md:inline">· Foster 2D &amp; Alfano Pc_max</span>
          </span>
        </div>

        <div className="flex items-center gap-3 text-[13px] text-[#d8dce5]">
          <ShieldCheck className="h-[18px] w-[18px] shrink-0 text-[#4cc38a]" strokeWidth={1.6} aria-hidden="true" />
          <span className="tabular-nums">
            <strong className="font-mono font-medium text-[#eef0f4]">
              {validationPassed}/{validationTotal}
            </strong>{' '}
            physics checks passed
            <span className="ml-2 hidden text-[#7d828e] md:inline">· Vallado, CW, OMM &amp; RK4+J2</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
