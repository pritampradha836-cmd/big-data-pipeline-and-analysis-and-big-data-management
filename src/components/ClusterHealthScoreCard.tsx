import React, { useEffect, useMemo, useState } from "react";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import type {
  ClusterNodeTelemetry,
  ClusterRegion,
  StreamAnomaly,
  StreamDataPoint,
} from "../types/analytics";
import type { TelemetryPalette } from "../lib/telemetryThemes";

export interface HealthWeights {
  lag: number;
  cpu: number;
  errorRate: number;
}

interface WeightPreset {
  id: string;
  label: string;
  weights: HealthWeights;
}

const WEIGHT_PRESETS: WeightPreset[] = [
  { id: "balanced", label: "Balanced", weights: { lag: 35, cpu: 35, errorRate: 30 } },
  { id: "lag", label: "Lag-Sensitive", weights: { lag: 55, cpu: 20, errorRate: 25 } },
  { id: "cpu", label: "CPU-Bound", weights: { lag: 20, cpu: 55, errorRate: 25 } },
  { id: "sla", label: "Zero-Error SLA", weights: { lag: 20, cpu: 20, errorRate: 60 } },
];

const WEIGHTS_STORAGE_KEY = "strataflux:streaming:health-weights";

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function readStoredWeights(): HealthWeights {
  try {
    const raw = window.localStorage.getItem(WEIGHTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<HealthWeights>;
      if (
        typeof parsed.lag === "number" &&
        typeof parsed.cpu === "number" &&
        typeof parsed.errorRate === "number" &&
        parsed.lag + parsed.cpu + parsed.errorRate > 0
      ) {
        return {
          lag: clamp(Math.round(parsed.lag), 0, 100),
          cpu: clamp(Math.round(parsed.cpu), 0, 100),
          errorRate: clamp(Math.round(parsed.errorRate), 0, 100),
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { lag: 35, cpu: 35, errorRate: 30 };
}

function computeLagScore(totalLag: number, nodeCount: number): number {
  const lagBudget = Math.max(2500, nodeCount * 1600);
  const ratio = clamp(totalLag / lagBudget, 0, 1.35);
  return clamp(100 * (1 - Math.pow(ratio, 1.18)), 0, 100);
}

function computeCpuScore(avgCpu: number, maxCpu: number): number {
  const effectiveCpu = avgCpu * 0.72 + maxCpu * 0.28;
  if (effectiveCpu <= 50) {
    return clamp(100 - effectiveCpu * 0.16, 0, 100);
  }
  return clamp(92 - Math.pow((effectiveCpu - 50) / 50, 1.35) * 92, 0, 100);
}

function computeErrorScore(errorRatePct: number): number {
  return clamp(100 * Math.exp(-errorRatePct * 0.42), 0, 100);
}

interface ClusterHealthScoreCardProps {
  nodes: ClusterNodeTelemetry[];
  streamHistory: StreamDataPoint[];
  anomalies: StreamAnomaly[];
  selectedRegion: "all" | ClusterRegion;
  grafanaMode?: boolean;
  neonGlow?: boolean;
  palette?: TelemetryPalette;
}

export const ClusterHealthScoreCard: React.FC<ClusterHealthScoreCardProps> = ({
  nodes,
  streamHistory,
  anomalies,
  selectedRegion,
  grafanaMode = false,
  neonGlow = false,
  palette,
}) => {
  const [weights, setWeights] = useState<HealthWeights>(() => readStoredWeights());
  const [showTuners, setShowTuners] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(WEIGHTS_STORAGE_KEY, JSON.stringify(weights));
    } catch {
      // Ignore storage write errors
    }
  }, [weights]);

  const normalizedWeights = useMemo(() => {
    const sum = weights.lag + weights.cpu + weights.errorRate;
    if (sum <= 0) {
      return { lag: 0.35, cpu: 0.35, errorRate: 0.3 };
    }
    return {
      lag: weights.lag / sum,
      cpu: weights.cpu / sum,
      errorRate: weights.errorRate / sum,
    };
  }, [weights]);

  const metrics = useMemo(() => {
    const nodeCount = Math.max(1, nodes.length);
    const totalLag = nodes.reduce((acc, n) => acc + n.partitionLag, 0);
    const peakNodeLag = nodes.reduce((max, n) => Math.max(max, n.partitionLag), 0);
    const avgCpu = nodes.reduce((acc, n) => acc + n.cpuPct, 0) / nodeCount;
    const maxCpu = nodes.reduce((max, n) => Math.max(max, n.cpuPct), 0);
    const degradedNodes = nodes.filter((n) => n.status === "Degraded").length;

    const latest = streamHistory[streamHistory.length - 1];
    const prev = streamHistory[streamHistory.length - 2] ?? latest;

    const openScoped = anomalies.filter(
      (a) => a.status !== "Resolved" && (selectedRegion === "all" || a.region === selectedRegion)
    );
    const criticalOpen = openScoped.filter((a) => a.severity === "Critical").length;
    const warningOpen = openScoped.filter((a) => a.severity === "Warning").length;

    const dropPct = latest
      ? Math.max(0, ((latest.eventsPerSec - latest.processedPerSec) / Math.max(0.01, latest.eventsPerSec)) * 100)
      : 0;
    const errorRatePct = Number(
      (dropPct * 0.35 + criticalOpen * 0.45 + warningOpen * 0.15 + degradedNodes * 0.35).toFixed(2)
    );

    const lagScore = computeLagScore(totalLag, nodeCount);
    const cpuScore = computeCpuScore(avgCpu, maxCpu);
    const errorScore = computeErrorScore(errorRatePct);

    const lagContribution = lagScore * normalizedWeights.lag;
    const cpuContribution = cpuScore * normalizedWeights.cpu;
    const errorContribution = errorScore * normalizedWeights.errorRate;
    const compositeScore = clamp(lagContribution + cpuContribution + errorContribution, 0, 100);

    // Compute prior tick composite estimate for smooth live delta tracking
    const prevLagTotal = prev
      ? selectedRegion === "all"
        ? Object.values(prev.regionConsumerLag).reduce((a, b) => a + b, 0)
        : prev.regionConsumerLag[selectedRegion] ?? totalLag
      : totalLag;
    const prevDropPct = prev
      ? Math.max(0, ((prev.eventsPerSec - prev.processedPerSec) / Math.max(0.01, prev.eventsPerSec)) * 100)
      : dropPct;
    const prevErrorPct = Number(
      (prevDropPct * 0.35 + criticalOpen * 0.45 + warningOpen * 0.15 + degradedNodes * 0.35).toFixed(2)
    );
    const prevComposite = clamp(
      computeLagScore(prevLagTotal, nodeCount) * normalizedWeights.lag +
        cpuScore * normalizedWeights.cpu +
        computeErrorScore(prevErrorPct) * normalizedWeights.errorRate,
      0,
      100
    );

    const deltaPts = compositeScore - prevComposite;

    // Historical score sparkline points across recent sliding window
    const sparkSamples = streamHistory.slice(-16).map((pt) => {
      const sampleLag =
        selectedRegion === "all"
          ? Object.values(pt.regionConsumerLag).reduce((a, b) => a + b, 0)
          : pt.regionConsumerLag[selectedRegion] ?? 0;
      const sampleDrop = Math.max(
        0,
        ((pt.eventsPerSec - pt.processedPerSec) / Math.max(0.01, pt.eventsPerSec)) * 100
      );
      const sampleErr = sampleDrop * 0.35 + criticalOpen * 0.45 + warningOpen * 0.15 + degradedNodes * 0.35;
      const cpuLoadFactor = latest ? clamp(pt.eventsPerSec / Math.max(0.2, latest.eventsPerSec), 0.72, 1.18) : 1;
      const estAvgCpu = clamp(avgCpu * cpuLoadFactor, 12, 99);
      const estMaxCpu = clamp(maxCpu * cpuLoadFactor, 18, 99);
      return clamp(
        computeLagScore(sampleLag, nodeCount) * normalizedWeights.lag +
          computeCpuScore(estAvgCpu, estMaxCpu) * normalizedWeights.cpu +
          computeErrorScore(sampleErr) * normalizedWeights.errorRate,
        0,
        100
      );
    });

    const status: {
      label: "Healthy" | "Watch" | "Degraded" | "Critical";
      color: string;
      textClass: string;
    } =
      compositeScore >= 85
        ? {
            label: "Healthy",
            color: grafanaMode && palette ? palette.processed : "#16a34a",
            textClass: "text-emerald-600 dark:text-emerald-400",
          }
        : compositeScore >= 70
          ? {
              label: "Watch",
              color: grafanaMode && palette ? palette.brokers["ap-south"] : "#d97706",
              textClass: "text-amber-600 dark:text-amber-400",
            }
          : compositeScore >= 50
            ? {
                label: "Degraded",
                color: "#f97316",
                textClass: "text-orange-600 dark:text-orange-400",
              }
            : {
                label: "Critical",
                color: grafanaMode && palette ? palette.slaLine : "#dc2626",
                textClass: "text-red-600 dark:text-red-400",
              };

    const weakestSignal = [
      { key: "Consumer Lag", score: lagScore },
      { key: "Node CPU", score: cpuScore },
      { key: "Error Rate", score: errorScore },
    ].sort((a, b) => a.score - b.score)[0];

    return {
      totalLag,
      peakNodeLag,
      avgCpu,
      maxCpu,
      errorRatePct,
      criticalOpen,
      warningOpen,
      lagScore,
      cpuScore,
      errorScore,
      lagContribution,
      cpuContribution,
      errorContribution,
      compositeScore,
      deltaPts,
      sparkSamples,
      status,
      weakestSignal,
    };
  }, [nodes, streamHistory, anomalies, selectedRegion, normalizedWeights, grafanaMode, palette]);

  const activePresetId =
    WEIGHT_PRESETS.find(
      (p) =>
        p.weights.lag === weights.lag &&
        p.weights.cpu === weights.cpu &&
        p.weights.errorRate === weights.errorRate
    )?.id ?? "custom";

  // Radial gauge geometry
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - metrics.compositeScore / 100);

  // Mini SVG sparkline path
  const sparkWidth = 136;
  const sparkHeight = 32;
  const sparkPath = useMemo(() => {
    const pts = metrics.sparkSamples;
    if (pts.length < 2) return "";
    const minVal = Math.min(...pts, 55);
    const maxVal = Math.max(...pts, 100);
    const span = Math.max(1, maxVal - minVal);
    return pts
      .map((val, idx) => {
        const x = (idx / (pts.length - 1)) * sparkWidth;
        const y = sparkHeight - 3 - ((val - minVal) / span) * (sparkHeight - 6);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [metrics.sparkSamples]);

  const panelClass = grafanaMode
    ? "border-[#22252b] bg-[#111217]"
    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900";
  const dividerClass = grafanaMode
    ? "border-[#22252b]"
    : "border-slate-200 dark:border-slate-800";
  const segmentedTrack = grafanaMode
    ? "bg-[#0d0f14] border-[#22252b]"
    : "bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800";
  const trackBg = grafanaMode ? "bg-[#1d2028]" : "bg-slate-100 dark:bg-slate-800";

  const lagAccent = grafanaMode && palette ? palette.ingested : "#2563eb";
  const cpuAccent = grafanaMode && palette ? palette.brokers["ap-south"] : "#d97706";
  const errAccent = grafanaMode && palette ? palette.slaLine : "#dc2626";

  const factors = [
    {
      id: "lag" as const,
      label: "Consumer Lag",
      weightPct: Math.round(normalizedWeights.lag * 100),
      rawWeight: weights.lag,
      subScore: metrics.lagScore,
      contribution: metrics.lagContribution,
      accent: lagAccent,
      readout: `${metrics.totalLag.toLocaleString()} msgs`,
      detail: `Peak node ${metrics.peakNodeLag.toLocaleString()} msgs`,
    },
    {
      id: "cpu" as const,
      label: "Node CPU Utilization",
      weightPct: Math.round(normalizedWeights.cpu * 100),
      rawWeight: weights.cpu,
      subScore: metrics.cpuScore,
      contribution: metrics.cpuContribution,
      accent: cpuAccent,
      readout: `${metrics.avgCpu.toFixed(1)}% avg`,
      detail: `Peak node ${metrics.maxCpu.toFixed(0)}% CPU`,
    },
    {
      id: "errorRate" as const,
      label: "Stream Error Rate",
      weightPct: Math.round(normalizedWeights.errorRate * 100),
      rawWeight: weights.errorRate,
      subScore: metrics.errorScore,
      contribution: metrics.errorContribution,
      accent: errAccent,
      readout: `${metrics.errorRatePct.toFixed(2)}%`,
      detail: `${metrics.criticalOpen} critical · ${metrics.warningOpen} warning`,
    },
  ];

  return (
    <section
      aria-label="Weighted Cluster Health Score"
      className={`border rounded-xl p-5 transition-colors ${panelClass}`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-inherit">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Weighted Cluster Health Score
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            Composite reliability index · {selectedRegion === "all" ? "Global Cluster" : selectedRegion} ·{" "}
            {nodes.length} nodes · Primary drag:{" "}
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {metrics.weakestSignal.key} ({metrics.weakestSignal.score.toFixed(0)}/100)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Weight Preset Segmented Buttons */}
          <div className={`flex flex-wrap items-center gap-0.5 p-1 border rounded-lg ${segmentedTrack}`}>
            {WEIGHT_PRESETS.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  onClick={() => setWeights(preset.weights)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? grafanaMode
                        ? "bg-[#222631] text-slate-100 shadow-xs"
                        : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setShowTuners((v) => !v)}
            aria-expanded={showTuners}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              grafanaMode
                ? "border-[#2b303b] bg-[#181b22] hover:bg-[#222631] text-slate-200"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {showTuners ? "Hide Weights" : "Tune Weights"}
          </button>
        </div>
      </div>

      {/* Main Content Split: Radial Composite Score + 3-Factor Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 items-center">
        {/* Left: Radial SVG Gauge & Live Trend Sparkline */}
        <div className={`lg:col-span-4 flex items-center gap-5 lg:pr-5 lg:border-r ${dividerClass}`}>
          <div className="relative w-28 h-28 shrink-0">
            <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90" aria-hidden="true">
              <defs>
                <filter id="neon-glow-health" x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke={grafanaMode ? "#1f232c" : "rgba(148,163,184,0.22)"}
                strokeWidth="8.5"
              />
              <circle
                cx="55"
                cy="55"
                r={radius}
                fill="none"
                stroke={metrics.status.color}
                strokeWidth="8.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                filter={neonGlow ? "url(#neon-glow-health)" : undefined}
                style={{ transition: "stroke-dashoffset 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-none"
                style={
                  grafanaMode && neonGlow
                    ? { color: metrics.status.color, textShadow: `0 0 14px ${metrics.status.color}66` }
                    : grafanaMode
                      ? { color: metrics.status.color }
                      : undefined
                }
              >
                {metrics.compositeScore.toFixed(1)}
              </span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                / 100
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-sm font-semibold ${grafanaMode ? "" : metrics.status.textClass}`}
                  style={grafanaMode ? { color: metrics.status.color } : undefined}
                >
                  {metrics.status.label}
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {metrics.deltaPts >= 0 ? "+" : ""}
                  {metrics.deltaPts.toFixed(1)} pts
                </span>
              </div>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                H = {metrics.lagContribution.toFixed(1)} + {metrics.cpuContribution.toFixed(1)} +{" "}
                {metrics.errorContribution.toFixed(1)}
              </p>
            </div>

            {sparkPath && (
              <div className="pt-1">
                <svg
                  viewBox={`0 0 ${sparkWidth} ${sparkHeight}`}
                  className="w-full max-w-[152px] h-8 overflow-visible"
                  aria-label="Recent cluster health score trend"
                >
                  <path
                    d={sparkPath}
                    fill="none"
                    stroke={metrics.status.color}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter={neonGlow ? "url(#neon-glow-health)" : undefined}
                  />
                </svg>
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  16-tick rolling health trend
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: 3 Weighted Factor Bars */}
        <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-3 gap-5">
          {factors.map((factor) => (
            <div key={factor.id} className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {factor.label}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  w = {factor.weightPct}%
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100"
                  style={grafanaMode ? { color: factor.accent } : undefined}
                >
                  {factor.subScore.toFixed(0)}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">/100</span>
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  +{factor.contribution.toFixed(1)} pts
                </span>
              </div>

              <div className={`h-1.5 w-full rounded-full overflow-hidden ${trackBg}`}>
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${clamp(factor.subScore, 2, 100)}%`,
                    backgroundColor: factor.accent,
                    boxShadow: neonGlow ? `0 0 8px ${factor.accent}99` : undefined,
                  }}
                />
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {factor.readout} · {factor.detail}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Collapsible Interactive Weight Tuning Panel */}
      {showTuners && (
        <div className={`mt-5 pt-4 border-t ${dividerClass} space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Algorithm Weights (auto-normalized to 100%)
            </span>
            <button
              onClick={() => setWeights({ lag: 35, cpu: 35, errorRate: 30 })}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Default (35 / 35 / 30)
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {factors.map((factor) => (
              <div key={factor.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label
                    htmlFor={`weight-slider-${factor.id}`}
                    className="text-slate-600 dark:text-slate-300"
                  >
                    {factor.label}
                  </label>
                  <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                    {factor.weightPct}%
                  </span>
                </div>
                <input
                  id={`weight-slider-${factor.id}`}
                  type="range"
                  min={5}
                  max={80}
                  step={5}
                  value={factor.rawWeight}
                  onChange={(e) => {
                    const nextVal = parseInt(e.target.value, 10);
                    setWeights((prev) => ({ ...prev, [factor.id]: nextVal }));
                  }}
                  className="w-full cursor-pointer"
                  style={{ accentColor: factor.accent }}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
