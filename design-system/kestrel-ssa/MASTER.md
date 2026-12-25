# Kestrel SSA — Design System Master Specification

> Generated with `ui-ux-pro-max` (`--density 8 --motion 3 --variance 5`) and refined under aerospace anti-slop discipline (LeoLabs / Kayhan Space / JPL Flight Dynamics instrumentation register — explicitly rejecting neon sci-fi HUD clichés, glassmorphism blur cards, purple/cyan gradients, and decorative emojis).

## 1. Visual Register & Principles

- **Register:** Precision Aerospace Flight-Dynamics Workstation (Dark Console Only)
- **Density:** 8/10 — high scan speed, tabular telemetry alignment, hairline separation
- **Motion:** 3/10 — calm, mechanical transitions (120–180ms ease-out), full `prefers-reduced-motion` support, real-time animation reserved exclusively for orbital propagation
- **Anti-Slop Constraints:**
  - Zero glowing neon borders, zero frosted blur panels, zero purple/pink AI gradients
  - Zero emojis as structural icons (uniform 1.5px stroke SVG icons via `lucide-react`)
  - Zero ornamental charts or fabricated live feeds — every plot encodes computed orbital state
  - Crisp `1px` architectural hairlines (`--border-subtle`, `--border-strong`) with `2px–4px` radii (instrumentation, not bubbly consumer cards)
  - Strict `font-variant-numeric: tabular-nums` on every numerical column, countdown, coordinate, and KPI

## 2. Color Tokens

| Role | Token | Hex | Notes |
|------|-------|-----|-------|
| Canvas (deep space) | `--bg-canvas` | `#06090F` | 3D globe backdrop & outer shell |
| Primary Surface | `--bg-panel` | `#0B101A` | Sidebars, header, inspector panels |
| Elevated Surface | `--bg-elevated` | `#111827` | Controls, hover states, nested cells |
| Active Row | `--bg-active` | `#162235` | Selected conjunction/row fill |
| Hairline Border | `--border-subtle` | `#1C273A` | Panel dividers, table rules |
| Strong Border | `--border-strong` | `#2B3B54` | Inputs, buttons, active outlines |
| Primary Ink | `--text-primary` | `#E6ECF5` | >14:1 contrast on `--bg-panel` |
| Secondary Ink | `--text-secondary` | `#9BAAC0` | >7.5:1 contrast on `--bg-panel` |
| Muted Label Ink | `--text-muted` | `#7E8FA8` | >5.1:1 contrast on `--bg-panel` |
| Instrumentation Accent | `--accent-primary` | `#38BDF8` | Selected track, focus ring, primary action |
| Maneuver / Safe Path | `--accent-maneuver` | `#2DD4BF` | Post-burn trajectory & cleared vector |
| Nominal / Pass | `--status-nominal` | `#10B981` | Low risk / validation pass |
| Watch / Advisory | `--status-watch` | `#F59E0B` | Moderate conjunction risk / staleness warning |
| Action / Elevated | `--status-action` | `#FB923C` | High risk approaching maneuver threshold |
| Critical / Emergency | `--status-critical` | `#EF4444` | Urgent conjunction alert (`Pc >= 1e-4` or close miss) |
| Debris Neutral | `--class-debris` | `#8FA0B8` | Unhighlighted debris cloud points |

## 3. Typography

- **UI / Headings / Controls:** `IBM Plex Sans` (`@fontsource/ibm-plex-sans`, 400 / 500 / 600)
- **Telemetry / Coordinates / TLE / Equations:** `IBM Plex Mono` (`@fontsource/ibm-plex-mono`, 400 / 500 / 600), always `tabular-nums`
- **Micro-labels:** 10px–11px uppercase, `letter-spacing: 0.08em`, `--text-muted`, never below 4.5:1 contrast
- **Body / Data rows:** 12px–13px, line-height 1.4
- **KPI / Telemetry Readouts:** 18px–22px monospace semibold, tight line-height 1.1

## 4. Layout Shell

- **Desktop (≥1024px):** Full-viewport `100dvh` workstation
  - Top Telemetry Bar: `48px` fixed
  - Main Workspace: `calc(100dvh - 48px)`
    - Orbit & Conjunctions: Left Rail (`304px`) + Center 3D/2D Viewport (with bottom `46px` Timeline Dock) + Right CDM Inspector (`348px`)
    - Maneuver Studio / Robustness Lab / Catalog: Dedicated multi-pane engineering consoles sharing the same top bar
- **Tablet & Mobile (375px–1023px):** Stacked/tabbed drawer navigation with clean horizontal overflow guards and accessible focus management.

## 5. Pre-Delivery Quality Gates

- WCAG AA 4.5:1+ contrast for all readable text, including muted labels and badges
- Visible 2px keyboard focus rings (`outline: 2px solid var(--accent-primary)`)
- Non-color-only severity signaling (badge label + geometric glyph/dot + distinct hue)
- `prefers-reduced-motion: reduce` respected for transitions and auto-playback defaults
- Clean wrapping for chips, labels, and narrow-width viewports (375px / 768px / 1024px / 1440px)
- Zero WebGL memory leaks on unmount (explicit geometry/material/texture/renderer disposal)
