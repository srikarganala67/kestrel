import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUp,
  Broadcast,
  CaretDown,
  Crosshair,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
} from '@phosphor-icons/react';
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

const NAV_LINKS = [
  { href: '#benefits', label: 'Benefits' },
  { href: '#method', label: 'Method' },
  { href: '#proof', label: 'Validation' },
  { href: '#faq', label: 'FAQ' },
];

const TAGLINE_WORDS =
  'Every close pass starts as raw orbital data. We turn uncertain tracks into clear risk rankings and fuel smart burns before the corridor closes.'.split(
    ' '
  );

const FAQ_ITEMS = [
  {
    q: 'What orbital data formats does Kestrel SSA accept?',
    a: 'You can screen the bundled CelesTrak public catalog offline, refresh live GP feeds through the Render API proxy, or drop your own two line element files, Alpha 5 catalog records, and CCSDS OMM JSON arrays.',
  },
  {
    q: 'How is collision probability calculated for each close approach?',
    a: 'Every conjunction projects the combined three sigma position covariance onto the encounter B plane perpendicular to relative velocity, then integrates probability via Foster 1992 polar quadrature with Chan and Alfano upper bound cross checks.',
  },
  {
    q: 'Why does stale tracking data hide real collision danger?',
    a: 'Along track uncertainty expands with epoch age, spreading probability density across a wide ellipse. Nominal probability can drop even while physical danger remains high, so Kestrel ranks events using both Foster probability and Alfano maximum risk.',
  },
  {
    q: 'How are avoidance maneuvers verified against other satellites?',
    a: 'Candidate impulses are seeded with Clohessy Wiltshire equations, refined with numerical RK4 and J2 integration including atmospheric drag, shifted to the updated time of closest approach, and screened against every remaining object in the catalog.',
  },
  {
    q: 'Can I export conjunction reports for external flight tools?',
    a: 'Yes. Each event inspector exports both structured JSON and standard CCSDS 508.0 B 1 Conjunction Data Messages in KVN notation using the TEME reference frame native to SGP4 ephemerides.',
  },
  {
    q: 'Does Kestrel SSA require an account or paid API key?',
    a: 'No. Every orbital calculation, WebGL Earth shader, validation suite, and stress test runs directly in your browser using public data and free tier hosting with zero signup required.',
  },
];

function RevealSection({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div ref={ref} className={`reveal-once ${visible ? 'is-visible' : ''} ${className}`}>
      {children}
    </div>
  );
}

/**
 * Scrollable showcase layered over the fixed photorealistic 4K 3D Earth canvas.
 * Follows the full landing structure: floating pill navigation with animated
 * mobile drawer, clean hero with one primary CTA, 3 outcome benefits,
 * mandatory word by word scroll tagline reveal, 3 step method, live validation
 * proof with hanging quote marks, FAQ, final CTA, and minimal footer.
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
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const taglineRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [revealedWords, setRevealedWords] = useState<number>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      ? TAGLINE_WORDS.length
      : 0
  );
  const [liveClock, setLiveClock] = useState(() => new Date().toISOString().slice(11, 19) + ' UTC');

  useEffect(() => {
    const id = window.setInterval(() => {
      setLiveClock(new Date().toISOString().slice(11, 19) + ' UTC');
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Single rAF-throttled scroll handler for the mandatory B11 word-by-word tagline reveal
  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setRevealedWords(TAGLINE_WORDS.length);
      return;
    }
    const scroller = scrollRef.current;
    const section = taglineRef.current;
    if (!scroller || !section) return;

    let ticking = false;
    const compute = () => {
      ticking = false;
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight || 900;
      const start = vh * 0.88;
      const end = vh * 0.28;
      const progress = Math.max(0, Math.min(1, (start - rect.top) / Math.max(1, start - end)));
      const nextCount = Math.round(progress * TAGLINE_WORDS.length);
      setRevealedWords((prev) => (prev === nextCount ? prev : nextCount));
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(compute);
      }
    };

    compute();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Lock Escape key to close mobile drawer cleanly
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const scrollToSection = (hash: string) => {
    setMenuOpen(false);
    const id = hash.replace(/^#/, '');
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const shellPct =
    screeningStats.totalPairs > 0
      ? Math.round((screeningStats.shellFilteredPairs / screeningStats.totalPairs) * 100)
      : 0;

  return (
    <div
      ref={scrollRef}
      className="landing-scroller fixed inset-0 z-40 overflow-y-auto overflow-x-clip"
      role="region"
      aria-label="Welcome to Kestrel SSA"
    >
      {/* Skip to content link for keyboard navigation */}
      <a
        href="#landing-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[90] focus:rounded-lg focus:bg-[#f5f5f5] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#000000]"
      >
        Skip to main content
      </a>

      {/* Compact floating pill navigation centered off the top edge */}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
        <nav
          aria-label="Primary"
          className="pointer-events-auto flex items-center justify-between gap-4 rounded-full liquid-pill px-3 py-2 sm:gap-6 sm:px-4"
        >
          <a
            href="#hero"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('#hero');
            }}
            className="flex shrink-0 items-center gap-2 whitespace-nowrap pr-1 text-[#f5f5f5]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" aria-hidden="true">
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
              <circle cx="19.1" cy="8.2" r="1.8" fill="#e55358" />
            </svg>
            <span className="title-4 tracking-tight text-[#f5f5f5]">Kestrel</span>
          </a>

          <div className="hidden items-center gap-4 md:flex">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(item.href);
                }}
                className="whitespace-nowrap caption-1 text-[#b5b5b5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
              >
                {item.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLaunch}
              className="btn-primary-light hidden h-9 cursor-pointer items-center justify-center rounded-full px-3 button-sm md:inline-flex"
            >
              Open console
            </button>

            {/* Animated menu toggle (two crisp lines morphing between menu and close states) */}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-controls="kestrel-mobile-menu"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#272727] text-[#f5f5f5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#313131] md:hidden"
            >
              <span
                className={`absolute h-[1.5px] w-4 rounded-full bg-[#f5f5f5] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  menuOpen ? 'translate-y-0 rotate-45' : '-translate-y-1.5 rotate-0'
                }`}
              />
              <span
                className={`absolute h-[1.5px] w-4 rounded-full bg-[#f5f5f5] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  menuOpen ? 'translate-y-0 -rotate-45' : 'translate-y-1.5 rotate-0'
                }`}
              />
            </button>
          </div>
        </nav>
      </div>

      {/* Full-height blurred mobile drawer with 60ms staggered link entrance */}
      <div
        id="kestrel-mobile-menu"
        aria-hidden={!menuOpen}
        className={`fixed inset-0 z-40 flex flex-col justify-between bg-[#000000]/92 px-6 pt-24 pb-10 backdrop-blur-2xl transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] md:hidden ${
          menuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex flex-col gap-6">
          {NAV_LINKS.map((item, i) => (
            <a
              key={item.href}
              href={item.href}
              tabIndex={menuOpen ? 0 : -1}
              onClick={(e) => {
                e.preventDefault();
                scrollToSection(item.href);
              }}
              className="heading-3 text-[#f5f5f5] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                opacity: menuOpen ? 1 : 0,
                transform: menuOpen ? 'translateY(0)' : 'translateY(24px)',
                transitionDelay: menuOpen ? `${Math.min(i * 60, 240)}ms` : '0ms',
              }}
            >
              {item.label}
            </a>
          ))}
        </div>

        <div
          className="space-y-3 transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            opacity: menuOpen ? 1 : 0,
            transform: menuOpen ? 'translateY(0)' : 'translateY(24px)',
            transitionDelay: menuOpen ? '300ms' : '0ms',
          }}
        >
          <button
            type="button"
            tabIndex={menuOpen ? 0 : -1}
            onClick={() => {
              setMenuOpen(false);
              onLaunch();
            }}
            className="btn-primary-light inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 button-md"
          >
            Open live console
            <ArrowRight className="cta-arrow h-4 w-4" weight="bold" aria-hidden="true" />
          </button>
          <p className="caption-2 text-center text-[#949494]">{dataSourceLabel} · {liveClock}</p>
        </div>
      </div>

      {/* Main scrollable landing narrative */}
      <main id="landing-main" className="relative z-10">
        {/* HERO (min-h-[100svh]): Living daylight-forward 4K Earth gleams on the right */}
        <section
          id="hero"
          className="relative flex min-h-[100svh] flex-col justify-end px-6 pt-24 pb-12 sm:justify-center sm:px-10 lg:px-16"
        >
          {/* Flat read-plane scrim: stronger on narrow mobile where text sits over Earth, ultra-light on desktop where Earth shifts right */}
          <div
            className="pointer-events-none absolute inset-0 bg-black/52 sm:bg-black/32 lg:bg-black/14"
            aria-hidden="true"
          />

          <div className="relative z-10 max-w-[680px]">
            <div
              className="appear appear--scale mb-6 inline-flex items-center gap-2 rounded-full border border-white/14 bg-[#181818]/85 px-3 py-1.5 backdrop-blur-md"
              style={{ ['--d' as string]: '40ms' }}
            >
              <span className="h-2 w-2 rounded-full bg-[#4cc38a] shadow-tint-safe" aria-hidden="true" />
              <span className="font-mono caption-4 text-[#f5f5f5] tabular-nums">
                {dataSourceLabel} · {liveClock}
              </span>
            </div>

            <h1 className="heading-1 hero-heading-gradient">
              <span className="block appear appear--soft" style={{ ['--d' as string]: '100ms' }}>
                Predict close passes.
              </span>
              <span className="block appear appear--soft" style={{ ['--d' as string]: '180ms' }}>
                Protect every orbit.
              </span>
            </h1>

            <p
              className="appear appear--soft mt-6 max-w-[540px] body-3 text-[#d4d4d4]"
              style={{ ['--d' as string]: '260ms' }}
            >
              Screen real CelesTrak orbital catalogs with SGP4, measure collision odds on the
              encounter B plane, and plan low fuel avoidance burns verified across every tracked
              object.
            </p>

            <div
              className="appear appear--soft mt-8 flex flex-wrap items-center gap-4"
              style={{ ['--d' as string]: '340ms' }}
            >
              <button
                type="button"
                onClick={onLaunch}
                className="btn-primary-light inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 py-2 button-md"
              >
                Open live console
                <ArrowRight className="cta-arrow h-4 w-4" weight="bold" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onReplayDemo}
                className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2 button-sm text-[#e0e0e0] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-white active:scale-[0.98]"
              >
                <PlayCircle className="h-5 w-5 text-[#6cb4e8]" weight="regular" aria-hidden="true" />
                Watch close pass
              </button>
            </div>

            {/* Single honest live proof row */}
            <dl
              className="appear appear--soft mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-white/12 pt-6"
              style={{ ['--d' as string]: '420ms' }}
            >
              <div>
                <dt className="caption-5 text-[#a3a3a3]">Tracked catalog</dt>
                <dd className="font-mono title-3 text-[#f5f5f5] tabular-nums">
                  {catalogCount} objects
                </dd>
              </div>
              <div>
                <dt className="caption-5 text-[#a3a3a3]">Critical alerts</dt>
                <dd className="font-mono title-3 text-[#f5f5f5] tabular-nums">
                  {criticalCount} active
                </dd>
              </div>
              <div>
                <dt className="caption-5 text-[#a3a3a3]">Validation suite</dt>
                <dd className="font-mono title-3 text-[#4cc38a] tabular-nums">
                  {validationPassed}/{validationTotal} passed
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Solid obsidian lower showcase (zero background gradients, disciplined grid lines) */}
        <div className="relative bg-[#000000] border-t border-white/10">
          {/* BENEFITS (3 outcome cards) */}
          <section id="benefits" className="mx-auto max-w-6xl px-6 py-20 lg:px-12 lg:py-24">
            <RevealSection>
              <div className="max-w-[680px]">
                <p className="caption-3 uppercase tracking-wider text-[#949494]">Capabilities</p>
                <h2 className="heading-3 mt-3 text-[#f5f5f5]">
                  Built for real flight screening decisions
                </h2>
                <p className="body-3 mt-4 text-[#b5b5b5]">
                  Every chart, risk score, and burn plan runs on live mathematical models in your
                  browser with no stubbed metrics or black box predictions.
                </p>
              </div>

              <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
                <article className="surface-card flex flex-col justify-between rounded-2xl p-6">
                  <div>
                    <div className="mb-6 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#1f1f1f] text-[#6cb4e8]">
                      <Broadcast className="h-5 w-5" weight="regular" aria-hidden="true" />
                    </div>
                    <h3 className="title-1 text-[#f5f5f5]">Real catalog ingestion</h3>
                    <p className="body-6 mt-3 text-[#b5b5b5]">
                      Parse standard two line elements, Alpha 5 catalog IDs, and CCSDS OMM JSON
                      feeds with decayed object filtering and an offline CelesTrak snapshot.
                    </p>
                  </div>
                  <p className="mt-6 font-mono caption-4 text-[#949494] tabular-nums">
                    {shellPct}% pairs shell pruned in {screeningStats.elapsedMs} ms
                  </p>
                </article>

                <article className="surface-card flex flex-col justify-between rounded-2xl p-6">
                  <div>
                    <div className="mb-6 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#1f1f1f] text-[#e55358]">
                      <Crosshair className="h-5 w-5" weight="regular" aria-hidden="true" />
                    </div>
                    <h3 className="title-1 text-[#f5f5f5]">Calibrated encounter risk</h3>
                    <p className="body-6 mt-3 text-[#b5b5b5]">
                      Compute Foster 2D collision probability on the B plane, compare Alfano maximum
                      risk bounds, and catch probability dilution caused by aging orbital data.
                    </p>
                  </div>
                  <p className="mt-6 font-mono caption-4 text-[#949494] tabular-nums">
                    16 x 32 Gauss Legendre quadrature
                  </p>
                </article>

                <article className="surface-card flex flex-col justify-between rounded-2xl p-6">
                  <div>
                    <div className="mb-6 inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-[#1f1f1f] text-[#42c5b1]">
                      <SlidersHorizontal className="h-5 w-5" weight="regular" aria-hidden="true" />
                    </div>
                    <h3 className="title-1 text-[#f5f5f5]">Fuel smart burn planning</h3>
                    <p className="body-6 mt-3 text-[#b5b5b5]">
                      Seed maneuvers with Clohessy Wiltshire dynamics, refine with RK4 plus J2 drag,
                      and reject any candidate that creates a new close approach.
                    </p>
                  </div>
                  <p className="mt-6 font-mono caption-4 text-[#949494] tabular-nums">
                    Full catalog secondary screening
                  </p>
                </article>
              </div>
            </RevealSection>
          </section>

          {/* MANDATORY B11 TAGLINE REVEAL SECTION (word-by-word illumination on scroll) */}
          <section
            ref={taglineRef}
            aria-label="Core mission statement"
            className="border-y border-white/10 bg-[#181818] px-6 py-24 lg:px-12 lg:py-32"
          >
            <div className="mx-auto max-w-6xl">
              <p className="heading-2 max-w-[680px] text-[#f5f5f5]">
                {TAGLINE_WORDS.map((word, idx) => {
                  const lit = idx < revealedWords;
                  return (
                    <span
                      key={`${word}-${idx}`}
                      className="inline-block mr-[0.26em] transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{ opacity: lit ? 1 : 0.28 }}
                    >
                      {word}
                    </span>
                  );
                })}
              </p>
            </div>
          </section>

          {/* HOW IT WORKS (01 / 02 / 03) */}
          <section id="method" className="mx-auto max-w-6xl px-6 py-20 lg:px-12 lg:py-24">
            <RevealSection>
              <div className="max-w-[680px]">
                <p className="caption-3 uppercase tracking-wider text-[#949494]">How it works</p>
                <h2 className="heading-3 mt-3 text-[#f5f5f5]">
                  From raw tracking files to verified avoidance
                </h2>
              </div>

              <ol className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
                {[
                  {
                    step: '01',
                    title: 'Propagate and screen',
                    body: 'Load live or bundled CelesTrak orbital sets, filter non overlapping altitude shells, and locate each closest approach with golden section refinement.',
                  },
                  {
                    step: '02',
                    title: 'Rank risk under uncertainty',
                    body: 'Project position covariance onto the B plane, compute nominal and worst case collision odds, and stress test recall across stale or noisy observations.',
                  },
                  {
                    step: '03',
                    title: 'Commit a safe maneuver',
                    body: 'Explore the delta velocity trade frontier, inspect the updated orbital track directly on the 3D globe, and export CCSDS CDM reports in JSON or KVN.',
                  },
                ].map((item) => (
                  <li key={item.step} className="surface-card rounded-2xl p-6">
                    <span className="font-mono title-3 text-[#949494] tabular-nums">{item.step}</span>
                    <h3 className="title-1 mt-4 text-[#f5f5f5]">{item.title}</h3>
                    <p className="body-6 mt-3 text-[#b5b5b5]">{item.body}</p>
                  </li>
                ))}
              </ol>
            </RevealSection>
          </section>

          {/* VALIDATION PROOF & HONEST ENGINEERING SCOPE (Rule 17 hanging quote marks) */}
          <section id="proof" className="border-t border-white/10 bg-[#181818] px-6 py-20 lg:px-12 lg:py-24">
            <RevealSection className="mx-auto grid max-w-6xl grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-5">
                <div className="surface-card rounded-2xl bg-[#1f1f1f] p-6">
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="h-6 w-6 text-[#4cc38a]" weight="regular" aria-hidden="true" />
                    <span className="title-2 text-[#f5f5f5]">Live physics verification</span>
                  </div>
                  <p className="heading-2 mt-4 font-mono text-[#4cc38a] tabular-nums">
                    {validationPassed} / {validationTotal}
                  </p>
                  <p className="body-6 mt-2 text-[#b5b5b5]">
                    Automated browser checks validate Vallado SGP4 vectors, orbital energy closure,
                    Foster probability parity, Clohessy Wiltshire seeding, Alpha 5 parsing, and
                    RK4 plus J2 drag trajectories every load.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7 lg:pl-8">
                <blockquote className="quote-hang heading-5 text-[#f5f5f5]">
                  This prototype focuses on transparent astrodynamics rather than invented accuracy
                  claims. Every probability, miss distance, and propellant figure comes directly
                  from equations you can inspect inside the repository.
                </blockquote>
                <p className="caption-1 mt-6 text-[#a3a3a3]">
                  Engineering scope note · Open source student research prototype, free tier
                  infrastructure, zero external paid services.
                </p>
              </div>
            </RevealSection>
          </section>

          {/* FAQ (AEO semantic <details> accordions) */}
          <section id="faq" className="mx-auto max-w-6xl px-6 py-20 lg:px-12 lg:py-24">
            <RevealSection>
              <div className="max-w-[680px]">
                <p className="caption-3 uppercase tracking-wider text-[#949494]">FAQ</p>
                <h2 className="heading-3 mt-3 text-[#f5f5f5]">Technical questions</h2>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
                {FAQ_ITEMS.map((item) => (
                  <details
                    key={item.q}
                    className="group surface-card rounded-2xl p-6 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] open:bg-[#1f1f1f]"
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 title-3 text-[#f5f5f5]">
                      <span>{item.q}</span>
                      <CaretDown
                        className="h-4 w-4 shrink-0 text-[#949494] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-open:rotate-180"
                        weight="bold"
                        aria-hidden="true"
                      />
                    </summary>
                    <p className="body-6 mt-4 text-[#b5b5b5]">{item.a}</p>
                  </details>
                ))}
              </div>
            </RevealSection>
          </section>

          {/* FINAL CTA */}
          <section className="border-t border-white/10 bg-[#181818] px-6 py-20 lg:px-12 lg:py-24">
            <RevealSection className="mx-auto max-w-[680px] text-center">
              <h2 className="heading-2 hero-heading-gradient">
                Inspect live orbits right now
              </h2>
              <p className="body-3 mx-auto mt-4 max-w-[520px] text-[#b5b5b5]">
                Jump straight into the 4K 3D globe, replay a close approach, stress test stale
                orbital tracking, and export standard CDM reports. Free and ready offline.
              </p>
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  onClick={onLaunch}
                  className="btn-primary-light inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-lg px-6 button-md"
                >
                  Open live console
                  <ArrowRight className="cta-arrow h-4 w-4" weight="bold" aria-hidden="true" />
                </button>
              </div>
            </RevealSection>
          </section>

          {/* Minimal footer with real links, credits, privacy, and back to top */}
          <footer className="border-t border-white/10 bg-[#000000] px-6 py-10 lg:px-12">
            <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:items-center md:justify-between">
              <div className="space-y-2">
                <p className="title-4 text-[#f5f5f5]">Kestrel SSA</p>
                <p className="caption-5 max-w-lg text-[#949494]">
                  Public orbital catalogs via CelesTrak. Planetary imagery adapted from NASA Blue
                  Marble and Solar System Scope under CC BY 4.0. All screening stays locally inside
                  your browser with no tracking cookies or personal data stored.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-5 caption-4 text-[#b5b5b5]">
                <a
                  href="https://github.com/srikarganala67/kestrel"
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
                >
                  GitHub repository
                </a>
                <a
                  href="https://kestrel-baiz.onrender.com/api/health"
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
                >
                  API health
                </a>
                <a
                  href="https://celestrak.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
                >
                  Data source
                </a>
                <button
                  type="button"
                  onClick={() => scrollToSection('#hero')}
                  className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap text-[#b5b5b5] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#f5f5f5]"
                >
                  <ArrowUp className="h-3.5 w-3.5" weight="bold" aria-hidden="true" />
                  Top
                </button>
              </div>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
