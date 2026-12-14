---
name: strataflux-platform
description: >
  Architecture, operational workflows, telemetry specifications, data science
  algorithms, and engineering guardrails for StrataFlux — a full-stack
  enterprise big data, real-time Kafka streaming observability, 3D WebGL cluster
  topology, predictive analytics, sandboxed Python studio, and free-tier Gemini
  AI reporting platform. Use this skill whenever maintaining, extending,
  debugging, or auditing features in the StrataFlux codebase.
---

# StrataFlux Platform Engineering Skill

This skill defines the system architecture, component contracts, telemetry formulas, backend API proxy rules, and UI conventions for **StrataFlux**. Follow these guidelines strictly when adding workspaces, telemetry widgets, data science modules, or server endpoints.

---

## 1. Tech Stack & Runtime Contract

- **Frontend**: React 19, TypeScript, Tailwind CSS v4 (`@import "tailwindcss";` + `@custom-variant dark (&:where(.dark, .dark *));`), Recharts, Three.js (WebGL2), Lucide icons.
- **Backend**: Node.js + Express (`server.ts`) running on port `3000` with Vite middleware in development (`npm run dev` via `tsx server.ts`) and static `dist/` serving in production (`npm start` via `node server.ts`).
- **AI Integration**: Server-side `@google/genai` SDK proxy (`/api/gemini/*`) restricted strictly to free-tier Gemini models:
  - `gemini-4-hydrogen` (`ThinkingLevel.HIGH` / `ThinkingLevel.MEDIUM`) for deep cluster audits, executive reports, and Python code generation/optimization.
  - `gemini-3.5-flash-lite` (`low_latency`) for sub-second anomaly triage, Kafka lag diagnostics, and script explanations.
- **Persistence**: Client preferences (theme, Grafana telemetry mode, neon palette, neon glow, health-score weights) use `window.localStorage` wrapped in safe `try/catch` blocks. No API keys or secrets are exposed to browser code.

---

## 2. Repository & Module Map

```text
/
├── server.ts                            # Express server, API routes, Vite dev middleware, error handler
├── server/
│   ├── gemini.ts                        # Dual-tier @google/genai client & error formatter
│   └── pythonRunner.ts                  # Sandboxed python3 executor + DataFrame VM fallback
├── src/
│   ├── App.tsx                          # Root shell, workspace routing, live telemetry loop, theme toggle
│   ├── index.css                        # Tailwind v4 setup, font vars, >3M/s spike pulse keyframes
│   ├── types/analytics.ts               # Shared TypeScript interfaces for telemetry, datasets, ML, reports
│   ├── lib/
│   │   ├── apiClient.ts                 # Typed fetch wrappers for /api/* and client CSV download utility
│   │   ├── dataScienceMath.ts           # Holt-Winters, Ridge Poly, PSI drift, Pearson r, K-Means++, Welch t-test, RFC-4180 CSV parser
│   │   ├── seedData.ts                  # Initial multi-region cluster nodes, datasets, scripts, baseline report
│   │   └── telemetryThemes.ts           # Neon color palettes (Cyber Cyan, Grafana Neon, Plasma Magenta, Phosphor Green)
│   └── components/
│       ├── StreamingDashboardView.tsx   # Real-time streaming workspace, Grafana dark mode, neon charts, CSV export
│       ├── ClusterHealthScoreCard.tsx   # Weighted cluster health score algorithm (lag + CPU + error rate)
│       ├── PartitionHeatmapMatrix.tsx   # Interactive 12-shard Kafka partition leader/skew/ISR heat-map
│       ├── BrokerLogTailViewer.tsx      # Real-time broker stdout & ingestion exception tail viewer
│       ├── ClusterTopology3DView.tsx    # Three.js WebGL2 cluster digital twin with 320 instanced packets
│       ├── DataCatalogView.tsx          # Lakehouse catalog, Z-Order compaction, CSV/JSON auto-profiler
│       ├── PredictiveLabView.tsx        # Time-series forecasting, drift detection, correlation, clustering, A/B testing
│       ├── PythonWorkbenchView.tsx      # Sandboxed Python studio with auto-charting & Gemini code assist
│       ├── ReportsAndAiView.tsx         # Executive report generator with Markdown/JSON/CSV/PDF export
│       ├── GeminiChatPanel.tsx          # Multi-turn StrataFlux AI architect drawer
│       ├── ArchitectureShowcaseModal.tsx# System architecture overview modal
│       ├── MarkdownView.tsx             # Safe Markdown + table renderer
│       └── ErrorBoundary.tsx            # React error boundary for resilient workspace rendering
```

---

## 3. Streaming Operations Workspace Specifications

All real-time observability features live under `src/components/StreamingDashboardView.tsx` and its dedicated sub-components:

### A. Grafana-Style Dark Telemetry Mode & Custom Neon Palettes
- Controlled via `grafanaMode` (`strataflux:streaming:grafana-mode`), `paletteId` (`strataflux:streaming:neon-palette`), and `neonGlow` (`strataflux:streaming:neon-glow`).
- When `grafanaMode` is active, the workspace wrapper applies `dark grafana-console bg-[#0b0c10] border-[#22252b]` with `#111217` panel surfaces so all nested components (including `MarkdownView`) maintain AA contrast even when the outer application is in Light mode.
- Palettes are defined centrally in `src/lib/telemetryThemes.ts` (`cyber`, `grafana`, `synth`, `matrix`).
- Each Recharts SVG defines a unique `<filter id="neon-glow-*">` (`feGaussianBlur` + `feMerge`) applied conditionally when `neonGlow` is enabled.

### B. High-Load Throughput Spike Pulse (`> 3.0M events/sec`)
- When aggregate `latest.eventsPerSec > 3.0`, all four live KPI metric cards receive the `.telemetry-spike-card` class defined in `src/index.css` (respecting `@media (prefers-reduced-motion: reduce)` and adapting cleanly to `.dark` and `.grafana-console`).

### C. Weighted Cluster Health Score Algorithm (`ClusterHealthScoreCard.tsx`)
Combines three live normalized telemetry signals into a `0–100` reliability score:
1. **Consumer Lag ($S_{\text{lag}}$)**: Penalizes total regional/cluster offset lag nonlinearly against an adaptive lag budget (`max(2500, nodeCount * 1600)`).
2. **Node CPU Utilization ($S_{\text{cpu}}$)**: Evaluates `0.72 * avgCpu + 0.28 * maxCpu` with steep saturation decay above 50% effective utilization.
3. **Stream Error Rate ($S_{\text{err}}$)**: Exponential error-budget decay driven by live ingress-vs-committed drop ratio, active `Critical`/`Warning` anomalies, and degraded node count.

$$H = \frac{w_{\text{lag}} S_{\text{lag}} + w_{\text{cpu}} S_{\text{cpu}} + w_{\text{err}} S_{\text{err}}}{w_{\text{lag}} + w_{\text{cpu}} + w_{\text{err}}}$$

Default weights: `35% Lag / 35% CPU / 30% Error Rate`, with presets (`Balanced`, `Lag-Sensitive`, `CPU-Bound`, `Zero-Error SLA`) and auto-normalized sliders persisted to `strataflux:streaming:health-weights`.

### D. Interactive Kafka Partition Distribution Heat-Map (`PartitionHeatmapMatrix.tsx`)
- 12-shard × node matrix with **Leaders**, **Skew %**, and **ISR Lag** views, topic filter, manual leader shift, global preferred-leader rebalance, and one-click Gemini skew triage.

### E. Real-Time Broker Tail Log Viewer (`BrokerLogTailViewer.tsx`)
- Maintains a capped ring buffer (200 lines) of live telemetry-driven `stdout` (`INFO`/`WARN`) offset commit events and `stderr` (`ERROR`) ingestion exceptions with expandable multi-line stack traces.
- Supports region scoping, severity tabs (`All`, `stdout`, `WARN`, `Exceptions`), instant text search, pause/resume tail, auto-follow scroll with `Jump to Latest`, clipboard copy, clear buffer, and `.log` file download.

---

## 4. Backend API Contract (`server.ts`)

| Endpoint | Method | Purpose | Model / Runtime |
| --- | --- | --- | --- |
| `/api/health` | `GET` | Server readiness & active model routing | Express |
| `/api/gemini/fast-triage` | `POST` | Sub-second anomaly & lag remediation | `gemini-3.5-flash-lite` |
| `/api/gemini/deep-analysis` | `POST` | Root-cause cluster & governance audits | `gemini-4-hydrogen` (`HIGH`/`MEDIUM`) |
| `/api/gemini/report` | `POST` | Executive Markdown report synthesis | `gemini-4-hydrogen` / `gemini-3.5-flash-lite` |
| `/api/gemini/python-assist` | `POST` | Generate, optimize, or explain Python scripts | `gemini-4-hydrogen` / `gemini-3.5-flash-lite` |
| `/api/gemini/chat` | `POST` | Multi-turn telemetry-aware AI architect chat | `gemini-4-hydrogen` / `gemini-3.5-flash-lite` |
| `/api/python/execute` | `POST` | Sandboxed script execution on dataset rows | `python3` stdlib + DataFrame VM fallback |

**Security Rules**:
- Keep `GEMINI_API_KEY` exclusively in server environment variables (`process.env.GEMINI_API_KEY`).
- Enforce payload caps (`4mb` JSON limit, `20000` char Python code cap, `400` row sample cap) and strict sandbox pattern checks in `server/pythonRunner.ts`.
- Always return structured JSON errors via `formatGeminiError` and the Express error middleware.

---

## 5. UI & Design Guardrails

- **Typography**: `Plus Jakarta Sans` (display), `Public Sans` (body), and `JetBrains Mono` with `.tabular-nums` on every numeric metric, timestamp, table cell, and chart axis.
- **No Static Pill Clutter**: Render static metadata as unboxed text separated by `·` or `/`. Reserve segmented button styling strictly for interactive controls with click handlers.
- **Single-Line Controls**: Apply `whitespace-nowrap shrink-0` to action buttons, filter tabs, and segmented toggles.
- **Dual-Theme Discipline**: Every new surface must pair light and dark classes (`bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800`) and optionally honor `grafanaMode`, `neonGlow`, and `palette` when inside Streaming Operations.
- **Accessible Semantics**: Never communicate status (`Healthy`, `Watch`, `Degraded`, `Critical`, `INFO`, `WARN`, `ERROR`) by color alone; always pair hue with an explicit text label.

---

## 6. Verification Checklist

Before finalizing any code change in StrataFlux:
1. Run `npm run lint` (`tsc --noEmit`) and verify zero TypeScript errors.
2. Run `npm run build` (`vite build`) and verify a clean production bundle.
3. Confirm no browser-side secrets, no `window.alert`/`window.open` calls, and no regressions to light/dark or Grafana telemetry contrast.
