# UI Design Decisions & Direction

This document records the foundational design decisions, visual language, design token architecture, and UX principles for the rebuilt BeamDrop interface.

---

## 1. Aesthetic Direction & Feel

- **Direction:** "Quiet Confidence" & Native Utility Console.
- **Philosophy:**
  - Content (files, text, transfers) is the hero; chrome is minimal and unobtrusive.
  - One primary action per screen.
  - Progressive disclosure: secondary controls reside in drawers, popovers, and menus.
  - Strict elimination of visual noise: no excessive gradient overlays, no neon borders, no persistent dashed dropboxes occupying phone viewports.
  - Dual-theme support: Dark-first (`#07080C` console dark base with glassmorphic cards) and an equally polished crisp light theme (`#F7F8FA`).

---

## 2. Typography & Fonts

- **UI Font:** `@fontsource-variable/inter` (self-hosted, zero CDN requests to comply with CSP).
- **Monospace Font:** `@fontsource/jetbrains-mono` (self-hosted) for transfer rates, file sizes, session codes, and ETA timestamps.
- **Tabular Numerics:** All dynamic counters (speeds, percentages, ETAs) strictly enforce `font-variant-numeric: tabular-nums` to eliminate layout jitter.
- **Type Scale:**
  - `title`: 22px (mobile) / 28px (desktop), weight 600, tracking -0.02em
  - `heading`: 17px (mobile) / 18px (desktop), weight 600, tracking -0.01em
  - `body`: 15px, weight 400/500, line-height 1.45
  - `small`: 13px, weight 400/500, line-height 1.4
  - `micro`: 12px, weight 500, line-height 1.3
  - Constraint: At most 3 visible type sizes per view to preserve visual calm.

---

## 3. Color & Token System

All color tokens are exposed via standard CSS variables in `apps/web/src/styles/tokens.css` and mapped to Tailwind's theme.

### Color Tokens

| Token | Dark Theme | Light Theme | Intent |
|---|---|---|---|
| `--bg` | `#07080C` | `#F7F8FA` | Base application canvas |
| `--surface` | `#12151C` | `#FFFFFF` | Cards, header bar, docked composer |
| `--surface-2` | `#181C25` | `#F0F2F6` | Elevated panels, inputs, peer bubbles |
| `--border` | `rgba(255, 255, 255, 0.08)` / `#242A36` | `#E3E6EC` | 1px clean hairlines |
| `--border-hover` | `rgba(255, 255, 255, 0.16)` | `#CBD1DC` | Interactive element hover |
| `--text` | `#F5F7FA` | `#12151C` | High-contrast readable copy |
| `--text-muted` | `#8D96A8` | `#5B6472` | Secondary metadata (passes WCAG AA) |
| `--accent` | `#6366F1` | `#4F5BEA` | Primary brand accent |
| `--accent-fg` | `#FFFFFF` | `#FFFFFF` | High-contrast text on accent |
| `--success` | `#22C55E` | `#12945A` | Direct connection, successful transfers |
| `--warning` | `#F59E0B` | `#A86A00` | Relayed routes, waiting states |
| `--danger` | `#EF4444` | `#D1364A` | Failures, cancellations, disconnects |

---

## 4. Layout & Responsive Geometry

- **Dynamic Viewport:** Roots use `min-height: 100dvh` combined with safe area insets (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`) so bottom composer and top headers are never clipped by mobile browser chrome.
- **Zero Horizontal Scroll:** Strict `overflow-x: hidden` and `min-width: 0` on flex/grid children. Bounded across 320px to 2560px viewports (`document.documentElement.scrollWidth <= window.innerWidth`).
- **Touch Targets:** Minimum 44×44px interactive bounds on touch devices with minimum 8px spacing between adjacent touch buttons.
- **Mobile Modality:** No persistent drag-and-drop box on mobile. Transfer initiated via pinned `[+]` composer dock opening an accessible Attach sheet.
- **Desktop Modality:** Window-wide drag-and-drop overlay that activates only during drag events. Left sidebar (300px) with calm connection status and desktop actions.

---

## 5. Motion & Micro-Interactions

- **Hover / Press:** 120ms ease.
- **State Changes:** 200ms cubic-bezier(0.2, 0.8, 0.2, 1).
- **Modals & Drawers:** 280ms cubic-bezier(0.2, 0.8, 0.2, 1).
- **Reduced Motion:** When `prefers-reduced-motion: reduce` is detected, animations and shimmers are disabled; transitions drop to 0ms.
- **File Transfer Progress:** Width transition strictly linear at 200ms (`transition: width 200ms linear`) to prevent progress jumping.
