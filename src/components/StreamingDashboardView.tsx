import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Download,
  Monitor,
  Palette,
  Pause,
  Play,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from "lucide-react";
import type {
  ClusterNodeTelemetry,
  ClusterRegion,
  StreamAnomaly,
  StreamDataPoint,
} from "../types/analytics";
import { callDeepAnalysis, callFastTriage, downloadCsv } from "../lib/apiClient";
import {
  TELEMETRY_PALETTES,
  TELEMETRY_PALETTE_LIST,
  type NeonPaletteId,
} from "../lib/telemetryThemes";
import { MarkdownView } from "./MarkdownView";
import { PartitionHeatmapMatrix } from "./PartitionHeatmapMatrix";
import { ClusterHealthScoreCard } from "./ClusterHealthScoreCard";
import { BrokerLogTailViewer } from "./BrokerLogTailViewer";

interface StreamingDashboardViewProps {
  streamHistory: StreamDataPoint[];
  anomalies: StreamAnomaly[];
  nodes: ClusterNodeTelemetry[];
  isStreaming: boolean;
  onToggleStreaming: () => void;
  targetLoadMeps: number;
  onChangeTargetLoad: (val: number) => void;
  onInjectBurst: () => void;
  onUpdateAnomaly: (id: string, patch: Partial<StreamAnomaly>) => void;
}

const REGION_OPTIONS: Array<{ id: "all" | ClusterRegion; label: string }> = [
  { id: "all", label: "All Regions" },
  { id: "us-east", label: "US East" },
  { id: "eu-central", label: "EU Central" },
  { id: "ap-south", label: "AP South" },
  { id: "us-west", label: "US West" },
];

const BROKER_SERIES: Array<{
  region: ClusterRegion;
  brokerId: string;
  label: string;
}> = [
  { region: "us-east", brokerId: "kafka-use1", label: "US East" },
  { region: "eu-central", brokerId: "kafka-euc1", label: "EU Central" },
  { region: "ap-south", brokerId: "kafka-aps1", label: "AP South" },
  { region: "us-west", brokerId: "kafka-usw2", label: "US West" },
];

const LAG_SLA_THRESHOLD = 2500;

const STORAGE_KEYS = {
  grafanaMode: "strataflux:streaming:grafana-mode",
  paletteId: "strataflux:streaming:neon-palette",
  neonGlow: "strataflux:streaming:neon-glow",
} as const;

function readStoredBoolean(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "true") return true;
    if (raw === "false") return false;
  } catch {
    // Ignore storage read errors in restricted iframe contexts
  }
  return fallback;
}

function readStoredPalette(fallback: NeonPaletteId): NeonPaletteId {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.paletteId);
    if (raw && raw in TELEMETRY_PALETTES) {
      return raw as NeonPaletteId;
    }
  } catch {
    // Ignore storage read errors
  }
  return fallback;
}

export const StreamingDashboardView: React.FC<StreamingDashboardViewProps> = ({
  streamHistory,
  anomalies,
  nodes,
  isStreaming,
  onToggleStreaming,
  targetLoadMeps,
  onChangeTargetLoad,
  onInjectBurst,
  onUpdateAnomaly,
}) => {
  const [selectedRegion, setSelectedRegion] = useState<"all" | ClusterRegion>("all");
  const [grafanaMode, setGrafanaMode] = useState<boolean>(() =>
    readStoredBoolean(STORAGE_KEYS.grafanaMode, true)
  );
  const [paletteId, setPaletteId] = useState<NeonPaletteId>(() =>
    readStoredPalette("cyber")
  );
  const [neonGlow, setNeonGlow] = useState<boolean>(() =>
    readStoredBoolean(STORAGE_KEYS.neonGlow, true)
  );
  const [hiddenBrokers, setHiddenBrokers] = useState<Record<ClusterRegion, boolean>>({
    "us-east": false,
    "eu-central": false,
    "ap-south": false,
    "us-west": false,
  });
  const [lagTriageLoading, setLagTriageLoading] = useState(false);
  const [lagTriageResult, setLagTriageResult] = useState<{
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [deepAuditLoading, setDeepAuditLoading] = useState(false);
  const [deepAuditResult, setDeepAuditResult] = useState<{
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.grafanaMode, String(grafanaMode));
      window.localStorage.setItem(STORAGE_KEYS.paletteId, paletteId);
      window.localStorage.setItem(STORAGE_KEYS.neonGlow, String(neonGlow));
    } catch {
      // Ignore storage write errors
    }
  }, [grafanaMode, paletteId, neonGlow]);

  const activePalette = TELEMETRY_PALETTES[paletteId];

  const latest = streamHistory[streamHistory.length - 1];
  const prev = streamHistory[streamHistory.length - 2] ?? latest;

  const currentEps =
    selectedRegion === "all"
      ? latest?.eventsPerSec ?? 0
      : latest?.regionThroughput[selectedRegion] ?? 0;
  const prevEps =
    selectedRegion === "all"
      ? prev?.eventsPerSec ?? 0
      : prev?.regionThroughput[selectedRegion] ?? 0;
  const epsDeltaPct = prevEps > 0 ? ((currentEps - prevEps) / prevEps) * 100 : 0;
  const isThroughputSpike = (latest?.eventsPerSec ?? 0) > 3.0;

  const filteredNodes =
    selectedRegion === "all" ? nodes : nodes.filter((n) => n.region === selectedRegion);
  const totalLag = filteredNodes.reduce((sum, n) => sum + n.partitionLag, 0);
  const avgCpu =
    filteredNodes.reduce((sum, n) => sum + n.cpuPct, 0) / Math.max(1, filteredNodes.length);

  const openAnomalies = anomalies.filter(
    (a) => a.status !== "Resolved" && (selectedRegion === "all" || a.region === selectedRegion)
  );

  const chartSeries = streamHistory.map((pt) => {
    const ingested =
      selectedRegion === "all" ? pt.eventsPerSec : pt.regionThroughput[selectedRegion];
    const processed =
      selectedRegion === "all"
        ? pt.processedPerSec
        : Number((pt.regionThroughput[selectedRegion] * 0.985).toFixed(2));
    return {
      timestamp: pt.timestamp,
      ingested,
      processed,
      latency: pt.p99LatencyMs,
    };
  });

  const regionalBarData = filteredNodes.map((n) => ({
    name: n.name.replace(/-\d+$/, ""),
    throughputK: Math.round(n.throughputEps / 1000),
    latencyMs: n.latencyMs,
    cpuPct: n.cpuPct,
  }));

  const lagTimelineData = streamHistory.map((pt) => ({
    timestamp: pt.timestamp,
    "us-east": pt.regionConsumerLag?.["us-east"] ?? 0,
    "eu-central": pt.regionConsumerLag?.["eu-central"] ?? 0,
    "ap-south": pt.regionConsumerLag?.["ap-south"] ?? 0,
    "us-west": pt.regionConsumerLag?.["us-west"] ?? 0,
  }));

  const visibleBrokers = BROKER_SERIES.filter(
    (b) => selectedRegion === "all" || b.region === selectedRegion
  );

  const latestLagSnapshot = lagTimelineData[lagTimelineData.length - 1];
  const peakWindowLag = lagTimelineData.reduce((peak, row) => {
    for (const b of visibleBrokers) {
      if (!hiddenBrokers[b.region]) {
        peak = Math.max(peak, row[b.region]);
      }
    }
    return peak;
  }, 0);

  function toggleBrokerVisibility(region: ClusterRegion) {
    setHiddenBrokers((prev) => ({ ...prev, [region]: !prev[region] }));
  }

  async function handleTriageLagTrend() {
    setErrorMsg(null);
    setLagTriageLoading(true);
    try {
      const res = await callFastTriage(
        "Regional Kafka Broker Partition Consumer Lag Timeline",
        {
          slaThresholdMessages: LAG_SLA_THRESHOLD,
          regionScope: selectedRegion,
          peakLagInWindow: peakWindowLag,
          latestRegionalLag: latestLagSnapshot,
          recentSamples: lagTimelineData.slice(-8),
        }
      );
      setLagTriageResult({
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Consumer lag triage failed.");
    } finally {
      setLagTriageLoading(false);
    }
  }

  async function handleFastTriage(anomaly: StreamAnomaly) {
    setErrorMsg(null);
    setTriagingId(anomaly.id);
    try {
      const res = await callFastTriage(
        `${anomaly.metric} spike on ${anomaly.partition} (${anomaly.region})`,
        {
          anomaly,
          liveThroughputMeps: latest?.eventsPerSec,
          p99LatencyMs: latest?.p99LatencyMs,
          totalPartitionLag: totalLag,
        }
      );
      onUpdateAnomaly(anomaly.id, {
        status: "Triaged",
        aiTriage: {
          text: res.text,
          model: res.model,
          latencyMs: res.latencyMs,
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Fast triage failed.");
    } finally {
      setTriagingId(null);
    }
  }

  async function handleDeepClusterAudit() {
    setErrorMsg(null);
    setDeepAuditLoading(true);
    try {
      const res = await callDeepAnalysis(
        "Perform root-cause capacity, backpressure, and partition skew diagnosis on the active multi-million-event stream.",
        {
          regionScope: selectedRegion,
          currentEventsPerSecMillions: currentEps,
          p99LatencyMs: latest?.p99LatencyMs,
          backpressurePct: latest?.backpressurePct,
          totalPartitionLag: totalLag,
          openAnomalies: openAnomalies.slice(0, 5),
          clusterNodes: filteredNodes,
        },
        "high_thinking"
      );
      setDeepAuditResult({
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Deep analysis failed.");
    } finally {
      setDeepAuditLoading(false);
    }
  }

  function handleExportTelemetryCsv() {
    if (streamHistory.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const headers = [
      "timestamp",
      "events_per_sec_m",
      "processed_per_sec_m",
      "p99_latency_ms",
      "backpressure_pct",
      "anomaly_score",
      "us_east_meps",
      "eu_central_meps",
      "ap_south_meps",
      "us_west_meps",
      "us_east_lag_msgs",
      "eu_central_lag_msgs",
      "ap_south_lag_msgs",
      "us_west_lag_msgs",
    ];
    const rows = streamHistory.map((pt) => ({
      timestamp: pt.timestamp,
      events_per_sec_m: pt.eventsPerSec,
      processed_per_sec_m: pt.processedPerSec,
      p99_latency_ms: pt.p99LatencyMs,
      backpressure_pct: pt.backpressurePct,
      anomaly_score: pt.anomalyScore,
      us_east_meps: pt.regionThroughput["us-east"],
      eu_central_meps: pt.regionThroughput["eu-central"],
      ap_south_meps: pt.regionThroughput["ap-south"],
      us_west_meps: pt.regionThroughput["us-west"],
      us_east_lag_msgs: pt.regionConsumerLag?.["us-east"] ?? 0,
      eu_central_lag_msgs: pt.regionConsumerLag?.["eu-central"] ?? 0,
      ap_south_lag_msgs: pt.regionConsumerLag?.["ap-south"] ?? 0,
      us_west_lag_msgs: pt.regionConsumerLag?.["us-west"] ?? 0,
    }));
    downloadCsv(`strataflux_stream_telemetry_${selectedRegion}_${stamp}.csv`, headers, rows);
  }

  function handleExportAnomaliesCsv() {
    const scopedAnomalies =
      selectedRegion === "all"
        ? anomalies
        : anomalies.filter((a) => a.region === selectedRegion);
    if (scopedAnomalies.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const headers = [
      "id",
      "timestamp",
      "region",
      "partition",
      "metric",
      "observed",
      "expected",
      "z_score",
      "severity",
      "status",
      "ai_triage_model",
      "ai_triage_summary",
    ];
    const rows = scopedAnomalies.map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      region: a.region,
      partition: a.partition,
      metric: a.metric,
      observed: a.observed,
      expected: a.expected,
      z_score: a.zScore,
      severity: a.severity,
      status: a.status,
      ai_triage_model: a.aiTriage?.model ?? "",
      ai_triage_summary: a.aiTriage?.text.replace(/\s+/g, " ").trim() ?? "",
    }));
    downloadCsv(`strataflux_anomaly_logs_${selectedRegion}_${stamp}.csv`, headers, rows);
  }

  const panelSurface = grafanaMode
    ? "border-[#22252b] bg-[#111217]"
    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900";
  const subtleBtn = grafanaMode
    ? "border-[#2b303b] bg-[#181b22] hover:bg-[#222631] text-slate-200"
    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200";
  const segmentedTrack = grafanaMode
    ? "bg-[#0d0f14] border-[#22252b]"
    : "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800";
  const gridStroke = grafanaMode ? "rgba(255,255,255,0.06)" : "rgba(148,163,184,0.2)";
  const axisTickColor = grafanaMode ? "#8e96a8" : "#64748b";
  const tooltipStyle = grafanaMode
    ? {
        backgroundColor: "#111217",
        border: `1px solid ${activePalette.ingested}55`,
        borderRadius: "8px",
        fontSize: "12px",
        color: "#f1f5f9",
        boxShadow: neonGlow
          ? `0 8px 28px rgba(0,0,0,0.65), 0 0 14px ${activePalette.ingested}26`
          : "0 8px 24px rgba(0,0,0,0.6)",
      }
    : {
        backgroundColor: "#0f172a",
        border: "1px solid #1e293b",
        borderRadius: "8px",
        fontSize: "12px",
        color: "#f8fafc",
      };

  const kpiGlowShadow = (color: string) =>
    grafanaMode && neonGlow ? { textShadow: `0 0 14px ${color}66` } : undefined;

  return (
    <div
      className={
        grafanaMode
          ? "dark grafana-console space-y-5 rounded-2xl border border-[#22252b] bg-[#0b0c10] p-5 text-slate-100 shadow-xl transition-colors"
          : "space-y-6 transition-colors"
      }
    >
      {/* Workspace Action Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-4 pb-4 border-b ${
          grafanaMode ? "border-[#22252b]" : "border-slate-200 dark:border-slate-800"
        }`}
      >
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Real-Time Event Stream Operations
            </h1>
            {grafanaMode && (
              <span
                className="font-mono text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border"
                style={{
                  color: activePalette.kpiAccent,
                  borderColor: `${activePalette.kpiAccent}44`,
                  backgroundColor: `${activePalette.kpiAccent}12`,
                }}
              >
                Grafana Dark
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Multi-region ingestion telemetry · {filteredNodes.length} active nodes · 2,304 Kafka partitions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Region Filter Segmented Control */}
          <div className={`flex items-center p-1 border rounded-lg ${segmentedTrack}`}>
            {REGION_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setSelectedRegion(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedRegion === opt.id
                    ? grafanaMode
                      ? "bg-[#222631] text-slate-100 shadow-xs"
                      : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            onClick={onToggleStreaming}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${subtleBtn}`}
          >
            {isStreaming ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isStreaming ? "Pause Stream" : "Resume Stream"}
          </button>

          <button
            onClick={onInjectBurst}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Inject Burst Spike
          </button>

          <button
            onClick={handleDeepClusterAudit}
            disabled={deepAuditLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Brain className="w-3.5 h-3.5" />
            {deepAuditLoading ? "Thinking..." : "Deep Cluster Audit"}
          </button>
        </div>
      </div>

      {/* Grafana Telemetry View Mode & Custom Neon Palette Toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${
          grafanaMode
            ? "border-[#22252b] bg-[#111217]"
            : "border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80"
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* Dedicated View Mode Switcher */}
          <div className={`inline-flex items-center p-0.5 border rounded-lg ${segmentedTrack}`}>
            <button
              onClick={() => setGrafanaMode(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                grafanaMode
                  ? "bg-[#222631] text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              <Monitor className="w-3.5 h-3.5" style={grafanaMode ? { color: activePalette.kpiAccent } : undefined} />
              Grafana Telemetry
            </button>
            <button
              onClick={() => setGrafanaMode(false)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                !grafanaMode
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Standard
            </button>
          </div>

          <div
            className={`hidden sm:block h-4 w-px ${
              grafanaMode ? "bg-[#22252b]" : "bg-slate-200 dark:bg-slate-800"
            }`}
          />

          {/* Custom Neon Palette Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-0.5">
              <Palette className="w-3.5 h-3.5" />
              Palette
            </span>
            {TELEMETRY_PALETTE_LIST.map((pal) => {
              const selected = pal.id === paletteId;
              return (
                <button
                  key={pal.id}
                  onClick={() => setPaletteId(pal.id)}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded-md border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? grafanaMode
                        ? "bg-[#1a1d25] text-slate-100"
                        : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                      : grafanaMode
                        ? "border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#171a21]"
                        : "border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                  style={
                    selected
                      ? {
                          borderColor: `${pal.ingested}88`,
                          boxShadow: neonGlow ? `0 0 10px ${pal.ingested}33` : undefined,
                        }
                      : undefined
                  }
                >
                  <span className="inline-flex items-center gap-0.5">
                    {pal.swatches.slice(0, 3).map((hex) => (
                      <span
                        key={hex}
                        className="w-2 h-2 rounded-xs"
                        style={{
                          backgroundColor: hex,
                          boxShadow: neonGlow ? `0 0 5px ${hex}aa` : undefined,
                        }}
                      />
                    ))}
                  </span>
                  <span>{pal.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Neon Glow Toggle + Grafana Refresh Readout */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setNeonGlow((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              neonGlow
                ? grafanaMode
                  ? "bg-[#181c24] text-slate-100"
                  : "bg-slate-900 text-white border-slate-800"
                : subtleBtn
            }`}
            style={
              neonGlow
                ? {
                    borderColor: `${activePalette.ingested}80`,
                    boxShadow: `0 0 12px ${activePalette.ingested}2e`,
                  }
                : undefined
            }
            aria-pressed={neonGlow}
          >
            <Sparkles
              className="w-3.5 h-3.5"
              style={neonGlow ? { color: activePalette.ingested } : undefined}
            />
            Neon Glow: {neonGlow ? "On" : "Off"}
          </button>

          {grafanaMode && (
            <span className="hidden lg:inline-block font-mono text-[11px] tabular-nums text-slate-400">
              REFRESH 2s · {isStreaming ? "STREAMING" : "PAUSED"} · {latest?.timestamp ?? "--:--:--"}
            </span>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            onClick={() => setErrorMsg(null)}
            className="text-red-600 dark:text-red-400 underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4-Column Live Telemetry Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div
          className={`p-4 rounded-xl border transition-colors relative overflow-hidden ${
            isThroughputSpike ? "telemetry-spike-card" : panelSurface
          }`}
        >
          {grafanaMode && !isThroughputSpike && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                backgroundColor: activePalette.ingested,
                boxShadow: neonGlow ? `0 0 10px ${activePalette.ingested}` : undefined,
              }}
            />
          )}
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Ingested Throughput</span>
            {isThroughputSpike && (
              <span className="font-mono text-[11px] font-semibold text-red-600 dark:text-red-400">
                &gt;3M Spike
              </span>
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                isThroughputSpike
                  ? "text-red-600 dark:text-red-400"
                  : grafanaMode
                    ? ""
                    : "text-slate-900 dark:text-slate-100"
              }`}
              style={
                !isThroughputSpike && grafanaMode
                  ? { color: activePalette.ingested, ...kpiGlowShadow(activePalette.ingested) }
                  : undefined
              }
            >
              {currentEps.toFixed(2)}M
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">events/sec</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span
              className={
                epsDeltaPct >= 0
                  ? "text-emerald-600 dark:text-emerald-400 font-medium"
                  : "text-amber-600 dark:text-amber-400 font-medium"
              }
            >
              {epsDeltaPct >= 0 ? "+" : ""}
              {epsDeltaPct.toFixed(1)}%
            </span>{" "}
            vs prior window · {isStreaming ? "Live" : "Paused"}
          </div>
        </div>

        <div
          className={`p-4 rounded-xl border transition-colors relative overflow-hidden ${
            isThroughputSpike ? "telemetry-spike-card" : panelSurface
          }`}
        >
          {grafanaMode && !isThroughputSpike && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                backgroundColor: activePalette.processed,
                boxShadow: neonGlow ? `0 0 10px ${activePalette.processed}` : undefined,
              }}
            />
          )}
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            P99 End-to-End Latency
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                isThroughputSpike
                  ? "text-amber-700 dark:text-amber-400"
                  : grafanaMode
                    ? ""
                    : "text-slate-900 dark:text-slate-100"
              }`}
              style={
                !isThroughputSpike && grafanaMode
                  ? { color: activePalette.processed, ...kpiGlowShadow(activePalette.processed) }
                  : undefined
              }
            >
              {(latest?.p99LatencyMs ?? 0).toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">ms</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            SLA target &lt; 25.0 ms · Backpressure {(latest?.backpressurePct ?? 0).toFixed(1)}%
          </div>
        </div>

        <div
          className={`p-4 rounded-xl border transition-colors relative overflow-hidden ${
            isThroughputSpike ? "telemetry-spike-card" : panelSurface
          }`}
        >
          {grafanaMode && !isThroughputSpike && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                backgroundColor: activePalette.brokers["ap-south"],
                boxShadow: neonGlow ? `0 0 10px ${activePalette.brokers["ap-south"]}` : undefined,
              }}
            />
          )}
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Partition Consumer Lag
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100"
              style={
                grafanaMode
                  ? {
                      color: activePalette.brokers["ap-south"],
                      ...kpiGlowShadow(activePalette.brokers["ap-south"]),
                    }
                  : undefined
              }
            >
              {totalLag.toLocaleString()}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">msgs</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Avg compute CPU {avgCpu.toFixed(1)}% across {filteredNodes.length} nodes
          </div>
        </div>

        <div
          className={`p-4 rounded-xl border transition-colors relative overflow-hidden ${
            isThroughputSpike ? "telemetry-spike-card" : panelSurface
          }`}
        >
          {grafanaMode && !isThroughputSpike && (
            <div
              className="absolute inset-x-0 top-0 h-[2px]"
              style={{
                backgroundColor: openAnomalies.some((a) => a.severity === "Critical")
                  ? activePalette.slaLine
                  : activePalette.brokers["us-west"],
                boxShadow: neonGlow
                  ? `0 0 10px ${
                      openAnomalies.some((a) => a.severity === "Critical")
                        ? activePalette.slaLine
                        : activePalette.brokers["us-west"]
                    }`
                  : undefined,
              }}
            />
          )}
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Stream Anomalies
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                openAnomalies.some((a) => a.severity === "Critical")
                  ? "text-red-600 dark:text-red-400"
                  : "text-slate-900 dark:text-slate-100"
              }`}
              style={
                grafanaMode
                  ? {
                      color: openAnomalies.some((a) => a.severity === "Critical")
                        ? activePalette.slaLine
                        : activePalette.brokers["us-west"],
                      ...kpiGlowShadow(
                        openAnomalies.some((a) => a.severity === "Critical")
                          ? activePalette.slaLine
                          : activePalette.brokers["us-west"]
                      ),
                    }
                  : undefined
              }
            >
              {openAnomalies.length}
            </span>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">open</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Z-score threshold ±2.2σ · Instant Gemini triage ready
          </div>
        </div>
      </div>

      {/* Weighted Cluster Health Score Algorithm Card */}
      <ClusterHealthScoreCard
        nodes={filteredNodes}
        streamHistory={streamHistory}
        anomalies={anomalies}
        selectedRegion={selectedRegion}
        grafanaMode={grafanaMode}
        neonGlow={neonGlow}
        palette={activePalette}
      />

      {/* Throughput Load Control + Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Main Real-Time Area Chart */}
        <div className={`xl:col-span-2 border rounded-xl p-5 ${panelSurface}`}>
          <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ingestion vs. Processed Event Stream (M events/sec)
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1">
                <span>Real-time 2s sliding window</span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-0.5 rounded-full"
                    style={{
                      backgroundColor: activePalette.ingested,
                      boxShadow: neonGlow ? `0 0 6px ${activePalette.ingested}` : undefined,
                    }}
                  />
                  Ingested
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-0.5 rounded-full"
                    style={{
                      backgroundColor: activePalette.processed,
                      boxShadow: neonGlow ? `0 0 6px ${activePalette.processed}` : undefined,
                    }}
                  />
                  Committed to Delta
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <label htmlFor="load-slider" className="whitespace-nowrap">
                  Load Target:
                </label>
                <input
                  id="load-slider"
                  type="range"
                  min={0.8}
                  max={5.0}
                  step={0.1}
                  value={targetLoadMeps}
                  onChange={(e) => onChangeTargetLoad(parseFloat(e.target.value))}
                  className="w-28 cursor-pointer"
                  style={{ accentColor: activePalette.ingested }}
                />
                <span className="font-mono tabular-nums font-medium w-14 text-right">
                  {targetLoadMeps.toFixed(1)}M/s
                </span>
              </div>
              <button
                onClick={handleExportTelemetryCsv}
                disabled={streamHistory.length === 0}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
              >
                <Download className="w-3.5 h-3.5" />
                Export Telemetry CSV
              </button>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <filter id="neon-glow-area" x="-20%" y="-25%" width="140%" height="150%">
                    <feGaussianBlur stdDeviation="3.4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <linearGradient id="ingestedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor={activePalette.ingested}
                      stopOpacity={grafanaMode ? 0.36 : 0.28}
                    />
                    <stop
                      offset="60%"
                      stopColor={activePalette.ingested}
                      stopOpacity={grafanaMode ? 0.1 : 0.08}
                    />
                    <stop offset="95%" stopColor={activePalette.ingested} stopOpacity={0.01} />
                  </linearGradient>
                  <linearGradient id="processedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="5%"
                      stopColor={activePalette.processed}
                      stopOpacity={grafanaMode ? 0.28 : 0.2}
                    />
                    <stop offset="95%" stopColor={activePalette.processed} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="timestamp"
                  tick={{
                    fontSize: 11,
                    fill: axisTickColor,
                    fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                  }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{
                    fontSize: 11,
                    fill: axisTickColor,
                    fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                  }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}M`}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Area
                  type="monotone"
                  dataKey="ingested"
                  name="Ingested (M/s)"
                  stroke={activePalette.ingested}
                  strokeWidth={grafanaMode ? 2.4 : 2.1}
                  fill="url(#ingestedGrad)"
                  filter={neonGlow ? "url(#neon-glow-area)" : undefined}
                  activeDot={{
                    r: 4.5,
                    fill: activePalette.ingested,
                    stroke: grafanaMode ? "#0b0c10" : "#ffffff",
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="processed"
                  name="Committed (M/s)"
                  stroke={activePalette.processed}
                  strokeWidth={grafanaMode ? 2.1 : 1.8}
                  fill="url(#processedGrad)"
                  filter={neonGlow ? "url(#neon-glow-area)" : undefined}
                  activeDot={{
                    r: 4,
                    fill: activePalette.processed,
                    stroke: grafanaMode ? "#0b0c10" : "#ffffff",
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Regional Node Throughput Bar Chart */}
        <div className={`border rounded-xl p-5 ${panelSurface}`}>
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Compute Node Distribution (K eps)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Live per-node event velocity and CPU balance
            </p>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={regionalBarData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
              >
                <defs>
                  <filter id="neon-glow-bar" x="-15%" y="-25%" width="130%" height="150%">
                    <feGaussianBlur stdDeviation="2.5" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <linearGradient id="neonBarGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor={activePalette.barStart} stopOpacity={0.92} />
                    <stop offset="100%" stopColor={activePalette.barEnd} stopOpacity={1} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis
                  type="number"
                  tick={{
                    fontSize: 11,
                    fill: axisTickColor,
                    fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                  }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}k`}
                />
                <YAxis
                  dataKey="name"
                  type="category"
                  width={106}
                  tick={{
                    fontSize: 11,
                    fill: axisTickColor,
                    fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                  }}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  cursor={{
                    fill: grafanaMode ? "rgba(255,255,255,0.04)" : "rgba(148,163,184,0.12)",
                  }}
                />
                <Bar
                  dataKey="throughputK"
                  name="Throughput (K eps)"
                  fill="url(#neonBarGrad)"
                  filter={neonGlow ? "url(#neon-glow-bar)" : undefined}
                  radius={[0, 4, 4, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Dedicated Regional Kafka Broker Partition Consumer Lag Timeline */}
      <div className={`border rounded-xl p-5 space-y-4 ${panelSurface}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Partition Consumer Lag Timeline — Regional Kafka Brokers
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Uncommitted offset backlog (messages) · Window peak{" "}
              <span
                className={`font-mono font-medium ${
                  peakWindowLag >= LAG_SLA_THRESHOLD
                    ? "text-red-600 dark:text-red-400"
                    : "text-slate-800 dark:text-slate-200"
                }`}
              >
                {peakWindowLag.toLocaleString()} msgs
              </span>{" "}
              · SLA threshold at {LAG_SLA_THRESHOLD.toLocaleString()} msgs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Interactive Regional Broker Series Toggles */}
            <div className={`flex flex-wrap items-center gap-1 p-1 border rounded-lg ${segmentedTrack}`}>
              {visibleBrokers.map((broker) => {
                const isHidden = hiddenBrokers[broker.region];
                const currentVal = latestLagSnapshot?.[broker.region] ?? 0;
                const brokerColor = activePalette.brokers[broker.region];
                return (
                  <button
                    key={broker.region}
                    onClick={() => toggleBrokerVisibility(broker.region)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isHidden
                        ? "text-slate-400 dark:text-slate-600 opacity-60"
                        : grafanaMode
                          ? "bg-[#222631] text-slate-100 shadow-xs"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs"
                    }`}
                  >
                    <span
                      className="w-2.5 h-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: brokerColor,
                        boxShadow: neonGlow && !isHidden ? `0 0 6px ${brokerColor}` : undefined,
                      }}
                    />
                    <span>{broker.label}</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {currentVal.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              onClick={handleTriageLagTrend}
              disabled={lagTriageLoading}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
            >
              <Zap
                className="w-3.5 h-3.5"
                style={{ color: grafanaMode ? activePalette.kpiAccent : undefined }}
              />
              {lagTriageLoading ? "Triaging..." : "Diagnose Lag"}
            </button>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={lagTimelineData} margin={{ top: 10, right: 16, left: -4, bottom: 0 }}>
              <defs>
                <filter id="neon-glow-lag" x="-20%" y="-25%" width="140%" height="150%">
                  <feGaussianBlur stdDeviation="3.1" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              <XAxis
                dataKey="timestamp"
                tick={{
                  fontSize: 11,
                  fill: axisTickColor,
                  fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{
                  fontSize: 11,
                  fill: axisTickColor,
                  fontFamily: grafanaMode ? "var(--font-mono)" : undefined,
                }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v}`)}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value: unknown, name: unknown) => [
                  `${Number(value ?? 0).toLocaleString()} msgs`,
                  String(name ?? ""),
                ]}
              />
              <ReferenceLine
                y={LAG_SLA_THRESHOLD}
                stroke={activePalette.slaLine}
                strokeDasharray="4 4"
                strokeOpacity={grafanaMode ? 0.9 : 0.75}
                label={{
                  value: "SLA 2.5k",
                  position: "insideTopRight",
                  fill: activePalette.slaLine,
                  fontSize: 10,
                }}
              />
              {visibleBrokers.map((broker) => {
                if (hiddenBrokers[broker.region]) return null;
                const brokerColor = activePalette.brokers[broker.region];
                return (
                  <Line
                    key={broker.region}
                    type="monotone"
                    dataKey={broker.region}
                    name={`${broker.label} (${broker.brokerId})`}
                    stroke={brokerColor}
                    strokeWidth={grafanaMode ? 2.4 : 2}
                    dot={false}
                    filter={neonGlow ? "url(#neon-glow-lag)" : undefined}
                    activeDot={{
                      r: 4.5,
                      fill: brokerColor,
                      stroke: grafanaMode ? "#0b0c10" : "#ffffff",
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                );
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>

        {lagTriageResult && (
          <div
            className={`pt-3 border-t ${
              grafanaMode ? "border-[#22252b]" : "border-slate-200 dark:border-slate-800"
            }`}
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Kafka Lag Diagnostic · {lagTriageResult.model} · {lagTriageResult.latencyMs} ms
              </span>
              <button
                onClick={() => setLagTriageResult(null)}
                className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <MarkdownView content={lagTriageResult.text} compact />
          </div>
        )}
      </div>

      {/* Interactive Kafka Partition Leader Distribution Heat-Map Matrix */}
      <PartitionHeatmapMatrix
        nodes={filteredNodes}
        selectedRegion={selectedRegion}
        grafanaMode={grafanaMode}
        neonGlow={neonGlow}
        palette={activePalette}
      />

      {/* Real-Time Broker Tail Log Stream Viewer (stdout & Ingestion Exceptions) */}
      <BrokerLogTailViewer
        streamHistory={streamHistory}
        nodes={nodes}
        anomalies={anomalies}
        selectedRegion={selectedRegion}
        isStreaming={isStreaming}
        grafanaMode={grafanaMode}
        neonGlow={neonGlow}
        palette={activePalette}
      />

      {/* Deep Cluster Audit Output (High Thinking gemini-4-hydrogen) */}
      {deepAuditResult && (
        <div className={`border rounded-xl p-5 ${panelSurface}`}>
          <div
            className={`flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b ${
              grafanaMode ? "border-[#22252b]" : "border-slate-200 dark:border-slate-800"
            }`}
          >
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Gemini High-Thinking Cluster Audit
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                {deepAuditResult.model} · ThinkingLevel.HIGH · {deepAuditResult.latencyMs} ms
              </p>
            </div>
            <button
              onClick={() => setDeepAuditResult(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>
          <MarkdownView content={deepAuditResult.text} />
        </div>
      )}

      {/* Live Anomaly Feed & Low-Latency Triage Table */}
      <div className={`border rounded-xl overflow-hidden ${panelSurface}`}>
        <div
          className={`px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
            grafanaMode ? "border-[#22252b]" : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Streaming Anomaly Detection & Low-Latency Triage
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Fast Triage uses Gemini 3.5 Flash-Lite for sub-second incident remediation
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {anomalies.length} tracked events
            </span>
            <button
              onClick={handleExportAnomaliesCsv}
              disabled={anomalies.length === 0}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
            >
              <Download className="w-3.5 h-3.5" />
              Export Anomalies CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr
                className={`border-b text-[11px] font-medium text-slate-500 dark:text-slate-400 ${
                  grafanaMode
                    ? "border-[#22252b] bg-[#16181f]"
                    : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40"
                }`}
              >
                <th className="py-2.5 px-4">ID / Time</th>
                <th className="py-2.5 px-4">Region / Partition</th>
                <th className="py-2.5 px-4">Metric</th>
                <th className="py-2.5 px-4 text-right">Observed</th>
                <th className="py-2.5 px-4 text-right">Expected</th>
                <th className="py-2.5 px-4 text-right">Z-Score</th>
                <th className="py-2.5 px-4">State</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody
              className={`divide-y text-xs ${
                grafanaMode ? "divide-[#22252b]" : "divide-slate-200 dark:divide-slate-800"
              }`}
            >
              {anomalies.map((item) => (
                <React.Fragment key={item.id}>
                  <tr
                    className={`transition-colors ${
                      grafanaMode
                        ? "hover:bg-[#181b22]"
                        : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{item.id}</div>
                      <div className="text-[11px] text-slate-500">{item.timestamp}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      <span className="font-medium">{item.region}</span>
                      <span className="text-slate-400 mx-1.5">/</span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">{item.partition}</span>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {item.metric}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {item.observed.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {item.expected.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-amber-700 dark:text-amber-400">
                      +{item.zScore.toFixed(2)}σ
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-medium ${
                          item.status === "Resolved"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : item.severity === "Critical"
                              ? "text-red-600 dark:text-red-400"
                              : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {item.severity} · {item.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => handleFastTriage(item)}
                          disabled={triagingId === item.id}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
                        >
                          <Zap
                            className="w-3 h-3 text-blue-600 dark:text-blue-400"
                            style={grafanaMode ? { color: activePalette.kpiAccent } : undefined}
                          />
                          {triagingId === item.id ? "Triaging..." : "Fast Triage"}
                        </button>
                        {item.status !== "Resolved" && (
                          <button
                            onClick={() => onUpdateAnomaly(item.id, { status: "Resolved" })}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 whitespace-nowrap shrink-0 cursor-pointer"
                            title="Mark Resolved"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Resolve
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {item.aiTriage && (
                    <tr className={grafanaMode ? "bg-[#0d0f14]" : "bg-slate-50/80 dark:bg-slate-950/60"}>
                      <td colSpan={8} className="px-5 py-3.5">
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mb-1.5">
                          Fast Triage · {item.aiTriage.model} · {item.aiTriage.latencyMs} ms
                        </div>
                        <MarkdownView content={item.aiTriage.text} compact />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
