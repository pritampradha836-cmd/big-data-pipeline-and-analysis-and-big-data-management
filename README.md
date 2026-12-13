# StrataFlux — Enterprise Big Data, Real-Time Streaming & Predictive Analytics Platform

StrataFlux is a full-stack enterprise big data operations, distributed streaming telemetry, applied data science, 3D cluster visualization, and AI-assisted executive reporting platform built with **React 19**, **TypeScript**, **Tailwind CSS v4**, **Express**, **Three.js**, **Recharts**, and **Google Gemini API**.

---

## Core Engineering Highlights

### 1. Real-Time Event Stream Operations
- **Multi-Region Telemetry Engine**: Simulates and tracks multi-million events/sec ingestion across four cloud regions (`us-east`, `eu-central`, `ap-south`, `us-west`) on a live 2-second sliding window with interactive load scaling and burst-spike injection.
- **High-Load Spike Feedback**: Live telemetry KPI cards automatically activate an animated pulse highlight whenever aggregate throughput exceeds `3.0M events/sec`.
- **Regional Kafka Partition Consumer Lag Timeline**: Multi-series Recharts timeline tracking uncommitted offset backlog per regional broker with interactive series toggles, SLA threshold reference line, and one-click Gemini lag diagnostics.
- **Interactive Kafka Partition Leader Distribution Heat-Map**: 12-shard × cluster-node matrix supporting **Leaders**, **Skew %**, and **ISR Lag** modes, topic filtering, single-shard leader shifting, global preferred-leader rebalancing, and AI skew analysis.
- **One-Click CSV Exports**: Export live stream telemetry windows and Z-score anomaly incident logs directly to CSV.

### 2. 3D WebGL Cluster Digital Twin
- Procedural **Three.js** WebGL2 topology featuring a central Lakehouse hub, 8 compute racks mapped to live cluster node telemetry, and **320 instanced event packets** traversing Catmull-Rom fiber conduits.
- Includes studio PMREM lighting, damped OrbitControls camera presets, hardware exploded-view slider, raycast node picking, and software-WebGL frame-fence pacing.

### 3. Big Data Lakehouse Catalog & Automated Profiler
- Manages Apache Iceberg, Delta Parquet, and Kafka Avro tables with Z-Order compaction simulation.
- Supports custom **CSV & JSON dataset uploads** using a quote-aware RFC-4180 parser that automatically computes schema types, null rates, cardinality, mean, standard deviation, min/max, and skewness.

### 4. Applied Data Science & Predictive Modeling Lab
- **Time-Series Forecasting & Concept Drift**: Browser-native implementations of Holt-Winters seasonal smoothing, Ridge Polynomial regression, Gradient Boosted ensemble, and Isolation Forest baseline with configurable confidence envelopes, residual histograms, SHAP-style feature attributions, and **Population Stability Index (PSI)** drift diagnostics.
- **Multivariate & Experimental Statistics**: Interactive Pearson correlation matrix with collinearity flagging, Euclidean **K-Means++ clustering** with approximate Silhouette scoring, and **Welch's two-sample A/B t-test** (p-value, Cohen's *d*, and 95% confidence intervals).

### 5. Enterprise Python Execution Studio
- Sandboxed server-side runner combining pure-stdlib `python3` execution with an automatic DataFrame VM fallback for PySpark/Pandas/Scikit-learn workflows (Z-score anomaly scans, distributed groupby skew audits, OLS regression).
- Includes strict AST/pattern sandboxing, auto-generated result charts, CSV table export, and Gemini code generation, linting, and optimization.

### 6. Dual-Tier Free Gemini AI & Executive Reporting
- All Gemini requests run through server-side Express proxy routes (`/api/gemini/*`) using free-tier models:
  - **`gemini-4-hydrogen`** (`ThinkingLevel.HIGH` / `MEDIUM`): Deep cluster root-cause audits, governance reviews, Python optimization, and executive report synthesis.
  - **`gemini-3.5-flash-lite`**: Sub-second anomaly triage, Kafka lag diagnostics, and quick script linting.
- Supports Markdown table rendering and export to **Markdown**, **JSON**, **CSV**, and **Print / PDF**.

---

## Architecture Overview

```text
[React 19 + TypeScript + Tailwind v4 Frontend]
 ├── Streaming Operations (Recharts + Partition Heat-Map + Live Pulse Telemetry)
 ├── 3D Cluster Digital Twin (Three.js WebGL2 + InstancedMesh)
 ├── Lakehouse Catalog (RFC-4180 CSV/JSON Auto-Profiler + Compaction)
 ├── Predictive Lab (Holt-Winters, Ridge, PSI, Pearson r, K-Means++, Welch t-Test)
 ├── Python Workbench (Code Editor + Chart/Table Runner)
 └── Reports & AI (Executive Briefs + Multi-Turn Gemini Architect Drawer)
        │
        ▼  REST / JSON (/api/*)
[Node.js + Express Backend (server.ts)]
 ├── /api/gemini/*    → Dual-tier Google Gemini SDK proxy (@google/genai)
 ├── /api/python/execute → Sandboxed Python3 & DataFrame VM runner
 └── /api/health      → Runtime & model routing health check
```

---

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables based on `.env.example`:
   ```bash
   GEMINI_API_KEY="your-gemini-api-key"
   ```
3. Start the full-stack development server (port `3000`):
   ```bash
   npm run dev
   ```
4. Type-check and build for production:
   ```bash
   npm run lint
   npm run build
   npm start
   ```
