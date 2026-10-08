# UI Skills Inventory & Mapping

This document inventories the installed Antigravity skills and maps them to each phase of the BeamDrop UI rebuild.

## 1. Relevant Skills Used

| Skill Name | Where Installed | What It's For | Which Phase It Applies To |
|---|---|---|---|
| `ui-ux` | `.agents/skills/ui-ux/` | Mandatory design authority for responsive layouts, touch ergonomics, mobile-first design, desktop utility architecture, component anatomy, 4-second IA test, and micro-interactions. | P1, P2, P3, P4, P5, P6, P7 |
| `frontend_design` | `.agents/skills/frontend_design/` | Distinctive, production-grade frontend design: avoiding generic templated AI aesthetics, crafting intentional typography & tokens, grounding UI in product utility, disciplined restraint. | P0, P1, P2, P3, P4, P5 |
| `ui_ux_pro_max` | `.agents/skills/ui_ux_pro_max/` | UI/UX design intelligence database: validated patterns (Minimal & Direct utility), touch target sizes (≥44×44px, ≥8px touch gap), accessibility (WCAG AA), tabular number rules. | P0, P1, P4, P7 |
| `enhance_ui` | `.agents/skills/enhance_ui/` | Systematic UI enhancement and verification workflow, including anti-regression checks (verifying event handlers, props contracts, zero code loss) and smoke tests. | P1, P2, P3, P4, P5, P6, P7 |

## 2. Global / Irrelevant Skills Evaluated

| Skill Name | Where Located | Status | Reason Judged Irrelevant |
|---|---|---|---|
| `ui-ux` (global) | `~/.gemini/antigravity/skills/ui-ux/` | Shadowed | Workspace version at `.agents/skills/ui-ux/` takes precedence and is customized for this workspace. |
| `accidental-data-loss-prevention` | `~/.gemini/antigravity/skills/` | Irrelevant | Applies to cloud storage/database resource deletion, not web UI refactoring. |
| `skill-repair` | `~/.gemini/antigravity/skills/` | Irrelevant | For debugging broken skills/manifests; all required skills are fully functional. |
| `bigquery-*`, `gcp-*`, `dbt-*`, etc. | `~/.gemini/antigravity/skills/` | Irrelevant | Cloud data engineering, BigQuery, and pipeline orchestration skills unrelated to peer-to-peer web apps. |
| `managing-python-dependencies` | `~/.gemini/antigravity/skills/` | Irrelevant | Python packaging guide; project is a TypeScript/React/Node workspace. |
| `ml-best-practices` | `~/.gemini/antigravity/skills/` | Irrelevant | Machine learning modeling guidance; unrelated to frontend UI. |
| `notebook-guidance` | `~/.gemini/antigravity/skills/` | Irrelevant | Jupyter notebook authoring; unrelated to this React web application. |
| `agy-customizations` | Builtin | Irrelevant | Extension authoring documentation; no new IDE plugins are being written. |
| `antigravity_guide` | Builtin | Irrelevant | General IDE navigation/command reference. |
| `permissioned-github` | Builtin | Irrelevant | GitHub repository management; not performing git push/PR workflows. |

## 3. Phase Coverage

- **P0 (Design Direction & Decisions):** `frontend_design`, `ui_ux_pro_max`, `ui-ux`
- **P1 (Tokens, Fonts & Primitives Gallery):** `ui-ux`, `ui_ux_pro_max`, `frontend_design`, `enhance_ui`
- **P2 (App Shell & Navigation):** `ui-ux`, `frontend_design`, `enhance_ui`
- **P3 (S1 Host Pair, S2 Guest Join, S3 Approval, S6 Error States):** `ui-ux`, `frontend_design`, `enhance_ui`
- **P4 (S4 Workspace, Timeline, Composer & Overlays):** `ui-ux`, `ui_ux_pro_max`, `frontend_design`, `enhance_ui`
- **P5 (File/Folder Cards, Lightbox, Previews & Toasts):** `ui-ux`, `frontend_design`, `enhance_ui`
- **P6 (S5 Settings, Diagnostics & Reset):** `ui-ux`, `enhance_ui`
- **P7 (Accessibility, Performance & Multi-Viewport Verification):** `ui_ux_pro_max`, `ui-ux`, `enhance_ui`
