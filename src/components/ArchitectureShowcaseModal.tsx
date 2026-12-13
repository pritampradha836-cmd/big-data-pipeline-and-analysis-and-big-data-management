import React, { useEffect } from "react";
import {
  Activity,
  ArrowUpRight,
  Box,
  Code2,
  Cpu,
  Database,
  FileText,
  Layers,
  Play,
  TrendingUp,
  X,
} from "lucide-react";
import type { WorkspaceId } from "../types/analytics";

interface ArchitectureShowcaseModalProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (ws: WorkspaceId) => void;
  onRunStressDemo: () => void;
  liveStats: {
    eventsPerSec: number;
    p99LatencyMs: number;
    totalStorageTb: number;
    nodeCount: number;
    modelR2: number;
  };
}

const MODULES: Array<{
  id: WorkspaceId;
  title: string;
  subtitle: string;
  tech: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: "stream",
    title: "Real-Time Stream & Partition Heat-Map",
    subtitle:
      "Multi-region 2-second event loop, regional Kafka consumer lag timeline, interactive 12-shard partition leader distribution heat-map, live rebalancing, >3M/s spike pulse, and CSV exports.",
    tech: "Recharts · Z-Score Detection · Kafka Leader Matrix",
    icon: Activity,
  },
  {
    id: "topology",
    title: "3D WebGL Cluster Digital Twin",
    subtitle:
      "Procedural Three.js data center with 8 compute racks, central lakehouse hub, 320 instanced event packets on Catmull-Rom fiber conduits, exploded hardware view, and raycast inspection.",
    tech: "Three.js · InstancedMesh · Studio PMREM",
    icon: Box,
  },
  {
    id: "catalog",
    title: "Lakehouse Governance & Auto-Profiler",
    subtitle:
      "Manages 890+ TB across Iceberg/Delta/Avro tables with RFC-4180 CSV/JSON upload ingestion, automated column distribution profiling (null rate, cardinality, skewness), and Z-Order compaction.",
    tech: "RFC-4180 Parser · Statistical Profiler · CSV Export",
    icon: Database,
  },
  {
    id: "predictive",
    title: "Predictive Modeling & Statistical Lab",
    subtitle:
      "Browser-native Holt-Winters, Ridge Polynomial, Gradient Boost, and Isolation Forest forecasting with confidence intervals, PSI concept drift, Pearson correlation matrix, K-Means++, and Welch's A/B t-test.",
    tech: "Holt-Winters · PSI Drift · K-Means++ · Welch t-Test",
    icon: TrendingUp,
  },
  {
    id: "python",
    title: "Enterprise Python Execution Workbench",
    subtitle:
      "Sandboxed server-side Python3 + DataFrame VM runtime executing Z-score anomaly scans, partition skew groupbys, and OLS regression with automatic charting, CSV export, and Gemini code optimization.",
    tech: "Express Sandbox · Python3 / DataFrame VM · AST Guard",
    icon: Code2,
  },
  {
    id: "reports",
    title: "Executive Reports & Dual-Tier Gemini AI",
    subtitle:
      "Server-side Gemini proxy routing complex reasoning to gemini-4-hydrogen (ThinkingLevel.HIGH) and sub-second incident triage to gemini-3.5-flash-lite with Markdown, JSON, CSV, and Print PDF export.",
    tech: "@google/genai · Server Proxy · Multi-Format Export",
    icon: FileText,
  },
];

const PIPELINE_STAGES = [
  {
    stage: "01. Ingestion",
    detail: "Multi-region Kafka Avro streams · 2,304 partitions · 2s telemetry loop",
  },
  {
    stage: "02. Lakehouse",
    detail: "Apache Iceberg & Delta Parquet catalog · RFC-4180 profiler · Z-Order compaction",
  },
  {
    stage: "03. Data Science",
    detail: "Time-series forecasting, PSI drift, Pearson r, K-Means++, Welch A/B, Python VM",
  },
  {
    stage: "04. Visualization",
    detail: "Recharts telemetry, Partition Heat-Map Matrix, Three.js WebGL2 3D cluster twin",
  },
  {
    stage: "05. AI Copilot",
    detail: "Free-tier server-side Gemini 4 Hydrogen & 3.5 Flash-Lite grounded in live telemetry",
  },
];

export const ArchitectureShowcaseModal: React.FC<ArchitectureShowcaseModalProps> = ({
  open,
  onClose,
  onNavigate,
  onRunStressDemo,
  liveStats,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65"
      role="dialog"
      aria-modal="true"
      aria-labelledby="architecture-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-blue-600 dark:text-blue-400">
              <Layers className="w-3.5 h-3.5" />
              <span>SYSTEM ARCHITECTURE &amp; TECHNICAL PORTFOLIO OVERVIEW</span>
            </div>
            <h2
              id="architecture-modal-title"
              className="mt-1 text-lg font-display font-bold tracking-tight text-slate-900 dark:text-slate-100"
            >
              StrataFlux — Enterprise Big Data, Real-Time Streaming &amp; Applied Data Science Platform
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close architecture overview"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Live Runtime Telemetry Proof Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
            <div className="p-3.5">
              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Live Stream</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {liveStats.eventsPerSec.toFixed(2)}M/s
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">P99 Latency</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {liveStats.p99LatencyMs.toFixed(1)} ms
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Lakehouse</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {liveStats.totalStorageTb.toFixed(1)} TB
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Cluster Nodes</div>
              <div className="mt-0.5 text-base font-bold text-slate-900 dark:text-slate-100">
                {liveStats.nodeCount} active
              </div>
            </div>
            <div className="p-3.5">
              <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">Model Fit</div>
              <div className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                R² {liveStats.modelR2.toFixed(4)}
              </div>
            </div>
          </div>

          {/* Interactive Stress Scenario Banner */}
          <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/80 bg-blue-50/70 dark:bg-blue-950/35 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5 max-w-xl">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Interactive Live Stress Demo (3.5M+ events/sec)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Launch a simulated multi-region throughput surge to see pulsing high-load KPI cards, Kafka consumer lag spikes, partition leader heat-map skew, and live anomaly detection react together.
              </p>
            </div>
            <button
              onClick={() => {
                onRunStressDemo();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run Live Stress Demo
            </button>
          </div>

          {/* End-to-End Architecture Flow */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Cpu className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>End-to-End Data &amp; ML Pipeline Architecture</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
              {PIPELINE_STAGES.map((item) => (
                <div
                  key={item.stage}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 space-y-1"
                >
                  <div className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {item.stage}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Interactive Workspace Walkthrough */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Explore Engineering Workspaces (Click to Inspect)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {MODULES.map((mod) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => {
                      onNavigate(mod.id);
                      onClose();
                    }}
                    className="group text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 hover:border-blue-500/60 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {mod.title}
                        </span>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0" />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {mod.subtitle}
                    </p>
                    <div className="mt-2.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {mod.tech}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Engineering Stack Footer Note */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span>Stack: React 19 · TypeScript · Tailwind CSS v4 · Express · Three.js · Recharts · @google/genai</span>
            <span>All Gemini API routes run server-side on free-tier models</span>
          </div>
        </div>
      </div>
    </div>
  );
};
