import React, { useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, Grid3X3, RotateCcw, Zap } from "lucide-react";
import type { ClusterNodeTelemetry, ClusterRegion } from "../types/analytics";
import { callFastTriage } from "../lib/apiClient";
import type { TelemetryPalette } from "../lib/telemetryThemes";
import { MarkdownView } from "./MarkdownView";

type HeatmapMetric = "leaders" | "skew" | "lag";
type TopicFilter = "all" | "clickstream" | "payments" | "iot";

interface TopicDefinition {
  id: TopicFilter;
  label: string;
  totalPartitions: number;
  replicationFactor: number;
}

const TOPICS: TopicDefinition[] = [
  { id: "all", label: "All Topics (2,304p)", totalPartitions: 2304, replicationFactor: 3 },
  { id: "clickstream", label: "clickstream.events (1,024p)", totalPartitions: 1024, replicationFactor: 3 },
  { id: "payments", label: "payments.risk.avro (512p)", totalPartitions: 512, replicationFactor: 3 },
  { id: "iot", label: "iot.telemetry.delta (768p)", totalPartitions: 768, replicationFactor: 3 },
];

const SHARD_COLUMNS = 12;

interface ShardCellData {
  nodeId: string;
  nodeName: string;
  nodeRegion: ClusterRegion;
  nodeRole: ClusterNodeTelemetry["role"];
  nodeStatus: ClusterNodeTelemetry["status"];
  colIndex: number;
  rangeLabel: string;
  leaderCount: number;
  idealLeaders: number;
  followerCount: number;
  skewPct: number;
  isrLagMsgs: number;
  underReplicated: number;
  throughputKeps: number;
  intensity: number; // 0..1 normalized heat
}

interface PartitionHeatmapMatrixProps {
  nodes: ClusterNodeTelemetry[];
  selectedRegion: "all" | ClusterRegion;
  grafanaMode?: boolean;
  neonGlow?: boolean;
  palette?: TelemetryPalette;
}

function deterministicWeight(nodeId: string, colIndex: number, topicId: TopicFilter): number {
  let hash = 2166136261;
  const key = `${nodeId}:${colIndex}:${topicId}`;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

function getHeatClasses(intensity: number, isDarkRisk: boolean, grafanaMode: boolean): string {
  if (grafanaMode) {
    if (intensity >= 0.84) return "bg-[#ff3b5c]/85 text-white border-[#ff3b5c]/70";
    if (intensity >= 0.66) return "bg-[#ffb800]/80 text-slate-950 border-[#ffb800]/60";
    if (intensity >= 0.46) return "bg-[#1a334d] text-[#e2f1ff] border-[#2d5885]";
    if (intensity >= 0.25) return "bg-[#16202e] text-slate-200 border-[#243247]";
    return "bg-[#16181d] text-slate-400 border-[#22252b]";
  }
  if (intensity >= 0.84) {
    return "bg-red-600 text-white border-red-700/40 dark:bg-red-600/90 dark:text-white dark:border-red-500/40";
  }
  if (intensity >= 0.66) {
    return isDarkRisk
      ? "bg-amber-500 text-slate-950 border-amber-600/30 dark:bg-amber-500/85 dark:text-slate-950 dark:border-amber-400/30"
      : "bg-amber-400/90 text-slate-950 border-amber-500/30 dark:bg-amber-500/75 dark:text-slate-950 dark:border-amber-400/30";
  }
  if (intensity >= 0.46) {
    return "bg-blue-500/80 text-white border-blue-600/30 dark:bg-blue-600/75 dark:text-white dark:border-blue-500/30";
  }
  if (intensity >= 0.25) {
    return "bg-blue-200/85 text-slate-900 border-blue-300/60 dark:bg-blue-900/60 dark:text-blue-100 dark:border-blue-800/70";
  }
  return "bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700/70";
}

function getNeonCellStyle(
  intensity: number,
  grafanaMode: boolean,
  neonGlow: boolean,
  palette?: TelemetryPalette
): React.CSSProperties | undefined {
  if (!palette || (!grafanaMode && !neonGlow)) return undefined;
  if (intensity >= 0.84) {
    return {
      backgroundColor: palette.slaLine,
      borderColor: palette.slaLine,
      color: "#ffffff",
      boxShadow: neonGlow ? `0 0 12px ${palette.slaLine}77` : undefined,
    };
  }
  if (intensity >= 0.66) {
    return {
      backgroundColor: palette.swatches[2],
      borderColor: palette.swatches[2],
      color: "#090b10",
      boxShadow: neonGlow ? `0 0 10px ${palette.swatches[2]}66` : undefined,
    };
  }
  if (intensity >= 0.46) {
    return {
      backgroundColor: `${palette.ingested}36`,
      borderColor: `${palette.ingested}88`,
      color: grafanaMode ? "#f8fafc" : undefined,
      boxShadow: neonGlow ? `0 0 8px ${palette.ingested}44` : undefined,
    };
  }
  if (intensity >= 0.25 && grafanaMode) {
    return {
      backgroundColor: `${palette.processed}1c`,
      borderColor: `${palette.processed}44`,
      color: "#d1fae5",
    };
  }
  return undefined;
}

export const PartitionHeatmapMatrix: React.FC<PartitionHeatmapMatrixProps> = ({
  nodes,
  selectedRegion,
  grafanaMode = false,
  neonGlow = false,
  palette,
}) => {
  const [metric, setMetric] = useState<HeatmapMetric>("leaders");
  const [topic, setTopic] = useState<TopicFilter>("all");
  // Per-cell manual/rebalance leader offset adjustments keyed by `${nodeId}:${colIndex}`
  const [balanceFactor, setBalanceFactor] = useState<number>(0); // 0 = raw live skew, 1 = rebalanced
  const [manualCellAdjust, setManualCellAdjust] = useState<Record<string, number>>({});
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageResult, setTriageResult] = useState<{
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);
  const [triageError, setTriageError] = useState<string | null>(null);

  const activeTopic = useMemo(
    () => TOPICS.find((t) => t.id === topic) ?? TOPICS[0],
    [topic]
  );

  // Build shard column headers
  const shardColumns = useMemo(() => {
    const perBucket = Math.ceil(activeTopic.totalPartitions / SHARD_COLUMNS);
    return Array.from({ length: SHARD_COLUMNS }, (_, idx) => {
      const start = idx * perBucket;
      const end = Math.min(activeTopic.totalPartitions - 1, (idx + 1) * perBucket - 1);
      return {
        colIndex: idx,
        shortLabel: `S${String(idx + 1).padStart(2, "0")}`,
        rangeLabel: `P${String(start).padStart(4, "0")}–P${String(end).padStart(4, "0")}`,
        bucketPartitions: end - start + 1,
      };
    });
  }, [activeTopic]);

  // Compute live matrix cells synchronized with cluster node telemetry
  const matrix = useMemo(() => {
    const nodeCount = Math.max(1, nodes.length);
    const totalThroughput = nodes.reduce((s, n) => s + n.throughputEps, 0) || 1;
    const avgThroughput = totalThroughput / nodeCount;

    const rows = nodes.map((node) => {
      const loadRatio = node.throughputEps / avgThroughput;
      const stressBoost =
        node.status === "Degraded" ? 0.42 : node.status === "Elevated" ? 0.22 : 0;

      const cells: ShardCellData[] = shardColumns.map((col) => {
        const idealLeaders = col.bucketPartitions / nodeCount;
        const seed = deterministicWeight(node.id, col.colIndex, topic);

        // Create realistic hotspot clusters (e.g. elevated/degraded nodes + specific partition shards)
        const hotspotBias =
          (seed > 0.78 ? 0.36 + (seed - 0.78) * 1.1 : (seed - 0.42) * 0.48) +
          (loadRatio - 1) * 0.52 +
          stressBoost;

        // Rebalance factor pulls skewed leader counts back toward idealLeaders
        const effectiveBias = hotspotBias * (1 - balanceFactor * 0.84);
        const cellKey = `${node.id}:${col.colIndex}`;
        const manualDelta = manualCellAdjust[cellKey] ?? 0;

        const rawLeaders = Math.max(
          1,
          Math.round(idealLeaders * (1 + effectiveBias) + manualDelta)
        );
        const skewPct = Number(
          (((rawLeaders - idealLeaders) / Math.max(1, idealLeaders)) * 100).toFixed(1)
        );

        const followerCount = Math.max(
          1,
          Math.round(idealLeaders * (activeTopic.replicationFactor - 1) + (seed - 0.5) * 4)
        );

        const lagMultiplier = Math.max(
          0.2,
          0.45 + Math.max(0, skewPct / 100) * 1.45 + seed * 0.6 + (node.status === "Degraded" ? 0.9 : 0)
        );
        const isrLagMsgs = Math.max(
          8,
          Math.round(
            (node.partitionLag / SHARD_COLUMNS) *
              lagMultiplier *
              (1 - balanceFactor * 0.52)
          )
        );

        const underReplicated =
          isrLagMsgs > 240 || (node.status === "Degraded" && skewPct > 22)
            ? Math.min(rawLeaders, Math.max(1, Math.round(isrLagMsgs / 180)))
            : 0;

        const throughputKeps = Math.round(
          (node.throughputEps / 1000 / SHARD_COLUMNS) * (rawLeaders / Math.max(1, idealLeaders))
        );

        let intensity = 0;
        if (metric === "leaders") {
          intensity = Math.min(1, Math.max(0, (rawLeaders / Math.max(1, idealLeaders) - 0.55) / 1.05));
        } else if (metric === "skew") {
          intensity = Math.min(1, Math.max(0, Math.abs(skewPct) / 55));
        } else {
          intensity = Math.min(1, Math.max(0, isrLagMsgs / 320));
        }

        return {
          nodeId: node.id,
          nodeName: node.name,
          nodeRegion: node.region,
          nodeRole: node.role,
          nodeStatus: node.status,
          colIndex: col.colIndex,
          rangeLabel: col.rangeLabel,
          leaderCount: rawLeaders,
          idealLeaders: Number(idealLeaders.toFixed(1)),
          followerCount,
          skewPct,
          isrLagMsgs,
          underReplicated,
          throughputKeps,
          intensity,
        };
      });

      const nodeLeaderTotal = cells.reduce((s, c) => s + c.leaderCount, 0);
      const nodeAvgSkew =
        cells.reduce((s, c) => s + Math.abs(c.skewPct), 0) / Math.max(1, cells.length);

      return {
        node,
        cells,
        nodeLeaderTotal,
        nodeAvgSkew,
      };
    });

    const allCells = rows.flatMap((r) => r.cells);
    const meanAbsSkew =
      allCells.reduce((s, c) => s + Math.abs(c.skewPct), 0) / Math.max(1, allCells.length);
    const balanceScore = Number(Math.max(42, Math.min(99.6, 100 - meanAbsSkew * 1.15)).toFixed(1));
    const hotspotCells = allCells.filter((c) => c.skewPct >= 25 || c.isrLagMsgs >= 220);
    const underReplicatedTotal = allCells.reduce((s, c) => s + c.underReplicated, 0);
    const hottestCell = allCells.reduce<ShardCellData | null>(
      (best, cur) => (!best || cur.skewPct > best.skewPct ? cur : best),
      null
    );

    return {
      rows,
      allCells,
      balanceScore,
      hotspotCount: hotspotCells.length,
      underReplicatedTotal,
      hottestCell,
    };
  }, [nodes, shardColumns, topic, activeTopic.replicationFactor, balanceFactor, manualCellAdjust, metric]);

  // Keep a valid cell selected for the bottom inspector strip
  const activeCell = useMemo(() => {
    if (selectedKey) {
      const found = matrix.allCells.find(
        (c) => `${c.nodeId}:${c.colIndex}` === selectedKey
      );
      if (found) return found;
    }
    return matrix.hottestCell ?? matrix.allCells[0] ?? null;
  }, [matrix.allCells, matrix.hottestCell, selectedKey]);

  // Gently drift balanceFactor slightly back toward live skew if a node degrades during a burst
  const degradedCount = nodes.filter((n) => n.status === "Degraded").length;
  useEffect(() => {
    if (degradedCount > 0 && balanceFactor > 0.35) {
      setBalanceFactor(0.35);
    }
  }, [degradedCount, balanceFactor]);

  function handleRebalanceAll() {
    setBalanceFactor(1);
    setManualCellAdjust({});
  }

  function handleResetDistribution() {
    setBalanceFactor(0);
    setManualCellAdjust({});
  }

  function handleTransferSingleShard(cell: ShardCellData) {
    if (nodes.length < 2) return;
    // Find the node with lowest leader count in this shard column
    const columnCells = matrix.allCells.filter((c) => c.colIndex === cell.colIndex);
    const coolest = columnCells.reduce<ShardCellData | null>(
      (min, c) => (c.nodeId !== cell.nodeId && (!min || c.leaderCount < min.leaderCount) ? c : min),
      null
    );
    if (!coolest) return;

    const transferCount = Math.max(1, Math.round((cell.leaderCount - cell.idealLeaders) * 0.7));
    if (transferCount <= 0) return;

    const fromKey = `${cell.nodeId}:${cell.colIndex}`;
    const toKey = `${coolest.nodeId}:${coolest.colIndex}`;
    setManualCellAdjust((prev) => ({
      ...prev,
      [fromKey]: (prev[fromKey] ?? 0) - transferCount,
      [toKey]: (prev[toKey] ?? 0) + transferCount,
    }));
  }

  async function handleAnalyzeSkew() {
    setTriageError(null);
    setTriageLoading(true);
    try {
      const topSkewed = [...matrix.allCells]
        .sort((a, b) => b.skewPct - a.skewPct)
        .slice(0, 5)
        .map((c) => ({
          node: c.nodeName,
          region: c.nodeRegion,
          shard: c.rangeLabel,
          leaders: c.leaderCount,
          ideal: c.idealLeaders,
          skewPct: c.skewPct,
          isrLagMsgs: c.isrLagMsgs,
        }));

      const res = await callFastTriage(
        `Kafka Partition Leader Distribution & Skew Matrix (${activeTopic.label})`,
        {
          regionScope: selectedRegion,
          balanceScorePct: matrix.balanceScore,
          hotspotShards: matrix.hotspotCount,
          underReplicatedPartitions: matrix.underReplicatedTotal,
          nodeLeaderTotals: matrix.rows.map((r) => ({
            node: r.node.name,
            region: r.node.region,
            leaders: r.nodeLeaderTotal,
            avgSkewPct: Number(r.nodeAvgSkew.toFixed(1)),
          })),
          hottestShards: topSkewed,
        }
      );
      setTriageResult({
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setTriageError(err instanceof Error ? err.message : "Partition skew analysis failed.");
    } finally {
      setTriageLoading(false);
    }
  }

  const isRebalanced = balanceFactor >= 0.95 && Object.keys(manualCellAdjust).length === 0;

  const panelClass = grafanaMode
    ? "border border-[#22252b] rounded-xl bg-[#111217] text-slate-100 overflow-hidden"
    : "border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden";

  const borderDiv = grafanaMode ? "border-[#22252b]" : "border-slate-200 dark:border-slate-800";
  const headingText = grafanaMode ? "text-slate-100" : "text-slate-900 dark:text-slate-100";
  const mutedText = grafanaMode ? "text-slate-400" : "text-slate-500 dark:text-slate-400";

  return (
    <div className={panelClass}>
      {/* Header & Controls */}
      <div className={`px-5 py-4 border-b ${borderDiv} flex flex-wrap items-start justify-between gap-4`}>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Grid3X3
              className="w-4 h-4 shrink-0"
              style={grafanaMode && palette ? { color: palette.ingested } : undefined}
            />
            <h2 className={`text-sm font-semibold ${headingText}`}>
              Kafka Partition Leader Distribution Heat-Map
            </h2>
          </div>
          <p className={`text-xs ${mutedText} tabular-nums`}>
            Leader balance score{" "}
            <span
              className={`font-mono font-semibold ${
                matrix.balanceScore >= 88
                  ? "text-emerald-500 dark:text-emerald-400"
                  : matrix.balanceScore >= 75
                    ? "text-amber-500 dark:text-amber-400"
                    : "text-red-500 dark:text-red-400"
              }`}
            >
              {matrix.balanceScore}%
            </span>{" "}
            · {matrix.hotspotCount} hotspot shards · {matrix.underReplicatedTotal} under-replicated · Click any cell to inspect
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Topic Selector */}
          <select
            aria-label="Select Kafka topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value as TopicFilter)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border focus:outline-none focus:ring-2 focus:ring-blue-600/30 cursor-pointer ${
              grafanaMode
                ? "border-[#2a2e37] bg-[#181b1f] text-slate-200"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            }`}
          >
            {TOPICS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          {/* Metric View Switcher */}
          <div
            className={`flex items-center p-0.5 border rounded-lg ${
              grafanaMode
                ? "bg-[#181b1f] border-[#2a2e37]"
                : "bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800"
            }`}
          >
            {(
              [
                { id: "leaders", label: "Leaders" },
                { id: "skew", label: "Skew %" },
                { id: "lag", label: "ISR Lag" },
              ] as Array<{ id: HeatmapMetric; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => setMetric(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  metric === m.id
                    ? grafanaMode
                      ? "bg-[#262a33] text-white"
                      : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                    : grafanaMode
                      ? "text-slate-400 hover:text-white"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Preferred Leader Rebalance / Reset */}
          {isRebalanced ? (
            <button
              onClick={handleResetDistribution}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                grafanaMode
                  ? "border-[#2a2e37] bg-[#181b1f] hover:bg-[#22262e] text-slate-200"
                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Live Skew
            </button>
          ) : (
            <button
              onClick={handleRebalanceAll}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                grafanaMode
                  ? "border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300"
                  : "border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300"
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Rebalance Leaders
            </button>
          )}

          <button
            onClick={handleAnalyzeSkew}
            disabled={triageLoading}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
              grafanaMode
                ? "border-[#2a2e37] bg-[#181b1f] hover:bg-[#22262e] text-slate-200"
                : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200"
            }`}
          >
            <Zap
              className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400"
              style={grafanaMode && palette ? { color: palette.ingested } : undefined}
            />
            {triageLoading ? "Analyzing..." : "Analyze Skew"}
          </button>
        </div>
      </div>

      {/* Heat-Map Matrix Grid */}
      <div className="p-5 overflow-x-auto">
        <div className="min-w-[760px]">
          {/* Column Header Row */}
          <div className="grid grid-cols-[188px_repeat(12,minmax(0,1fr))_76px] gap-1.5 mb-2 items-end">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1">
              Cluster Node / Region
            </div>
            {shardColumns.map((col) => (
              <div
                key={col.colIndex}
                title={col.rangeLabel}
                className="text-center font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400"
              >
                {col.shortLabel}
              </div>
            ))}
            <div className="text-right font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400 pr-1">
              Total
            </div>
          </div>

          {/* Node Rows */}
          <div className="space-y-1.5">
            {matrix.rows.map(({ node, cells, nodeLeaderTotal }) => (
              <div
                key={node.id}
                className="grid grid-cols-[188px_repeat(12,minmax(0,1fr))_76px] gap-1.5 items-center"
              >
                {/* Node Row Label */}
                <div className="px-1 pr-2 min-w-0">
                  <div className={`text-xs font-medium truncate ${headingText}`}>
                    {node.name}
                  </div>
                  <div className={`text-[10px] font-mono ${mutedText} flex items-center gap-1.5`}>
                    <span>{node.region}</span>
                    <span>·</span>
                    <span
                      className={
                        node.status === "Degraded"
                          ? "text-red-500 dark:text-red-400 font-medium"
                          : node.status === "Elevated"
                            ? "text-amber-500 dark:text-amber-400 font-medium"
                            : "text-slate-400"
                      }
                    >
                      {node.status}
                    </span>
                  </div>
                </div>

                {/* 12 Interactive Shard Cells */}
                {cells.map((cell) => {
                  const key = `${cell.nodeId}:${cell.colIndex}`;
                  const isSelected =
                    activeCell?.nodeId === cell.nodeId && activeCell?.colIndex === cell.colIndex;

                  const displayValue =
                    metric === "leaders"
                      ? String(cell.leaderCount)
                      : metric === "skew"
                        ? `${cell.skewPct >= 0 ? "+" : ""}${Math.round(cell.skewPct)}%`
                        : `${cell.isrLagMsgs}`;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedKey(key)}
                      aria-label={`${cell.nodeName} ${cell.rangeLabel}: ${cell.leaderCount} leaders, ${cell.skewPct}% skew, ${cell.isrLagMsgs} lag`}
                      title={`${cell.nodeName} · ${cell.rangeLabel} — ${cell.leaderCount} leaders (${cell.skewPct >= 0 ? "+" : ""}${cell.skewPct}% skew) · ${cell.isrLagMsgs} msgs lag`}
                      style={getNeonCellStyle(cell.intensity, grafanaMode, neonGlow, palette)}
                      className={`h-9 rounded-md border font-mono text-[11px] tabular-nums font-medium flex items-center justify-center transition-all cursor-pointer ${getHeatClasses(
                        cell.intensity,
                        metric === "lag",
                        grafanaMode
                      )} ${
                        isSelected
                          ? grafanaMode
                            ? "ring-2 ring-white ring-offset-1 ring-offset-[#111217] scale-[1.03] z-10"
                            : "ring-2 ring-slate-900 dark:ring-white ring-offset-1 ring-offset-white dark:ring-offset-slate-900 scale-[1.03] z-10"
                          : "hover:brightness-95 dark:hover:brightness-110"
                      }`}
                    >
                      {displayValue}
                    </button>
                  );
                })}

                {/* Row Total Leaders */}
                <div
                  className={`text-right pr-1 font-mono text-xs tabular-nums font-semibold ${
                    grafanaMode ? "text-slate-200" : "text-slate-800 dark:text-slate-200"
                  }`}
                >
                  {nodeLeaderTotal}
                  <span className="text-[10px] font-normal text-slate-400 ml-0.5">p</span>
                </div>
              </div>
            ))}
          </div>

          {/* Color Scale Legend */}
          <div
            className={`mt-4 pt-3 border-t ${borderDiv} flex flex-wrap items-center justify-between gap-3 text-[11px] ${mutedText}`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`font-medium ${
                  grafanaMode ? "text-slate-300" : "text-slate-600 dark:text-slate-300"
                }`}
              >
                {metric === "leaders"
                  ? "Leader Density:"
                  : metric === "skew"
                    ? "Skew Severity:"
                    : "ISR Lag Heat:"}
              </span>
              <div className="flex items-center gap-1">
                {palette && (grafanaMode || neonGlow) ? (
                  <>
                    <span className="w-4 h-3 rounded-xs bg-[#16181d] border border-[#2a2e37]" />
                    <span
                      className="w-4 h-3 rounded-xs"
                      style={{ backgroundColor: `${palette.processed}44` }}
                    />
                    <span
                      className="w-4 h-3 rounded-xs"
                      style={{ backgroundColor: `${palette.ingested}88` }}
                    />
                    <span
                      className="w-4 h-3 rounded-xs"
                      style={{ backgroundColor: palette.swatches[2] }}
                    />
                    <span
                      className="w-4 h-3 rounded-xs"
                      style={{ backgroundColor: palette.slaLine }}
                    />
                  </>
                ) : (
                  <>
                    <span className="w-4 h-3 rounded-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
                    <span className="w-4 h-3 rounded-xs bg-blue-200/85 dark:bg-blue-900/60" />
                    <span className="w-4 h-3 rounded-xs bg-blue-500/80 dark:bg-blue-600/75" />
                    <span className="w-4 h-3 rounded-xs bg-amber-400/90 dark:bg-amber-500/80" />
                    <span className="w-4 h-3 rounded-xs bg-red-600" />
                  </>
                )}
              </div>
              <span className="font-mono">
                {metric === "leaders"
                  ? "Under-loaded → Balanced → Hot Leader"
                  : metric === "skew"
                    ? "0% → ±25% → ≥50% Skew"
                    : "Nominal → 180+ → 280+ msgs"}
              </span>
            </div>
            <span className="font-mono tabular-nums">
              RF={activeTopic.replicationFactor} · {SHARD_COLUMNS} shard buckets ·{" "}
              {activeTopic.totalPartitions.toLocaleString()} partitions
            </span>
          </div>
        </div>
      </div>

      {/* Pinned Cell Inspector Strip */}
      {activeCell && (
        <div
          className={`px-5 py-3.5 border-t ${borderDiv} ${
            grafanaMode ? "bg-[#0d0f13]" : "bg-slate-50/70 dark:bg-slate-950/50"
          } flex flex-wrap items-center justify-between gap-4`}
        >
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <div>
              <div className={`text-[11px] ${mutedText}`}>Selected Shard</div>
              <div className={`font-semibold ${headingText}`}>
                {activeCell.nodeName}{" "}
                <span className={`font-mono font-normal ${mutedText}`}>
                  · {activeCell.rangeLabel}
                </span>
              </div>
            </div>

            <div>
              <div className={`text-[11px] ${mutedText}`}>Leaders / Ideal</div>
              <div className={`font-mono tabular-nums font-semibold ${headingText}`}>
                {activeCell.leaderCount}{" "}
                <span className={`font-normal ${mutedText}`}>
                  / {activeCell.idealLeaders} ({activeCell.skewPct >= 0 ? "+" : ""}
                  {activeCell.skewPct}%)
                </span>
              </div>
            </div>

            <div>
              <div className={`text-[11px] ${mutedText}`}>Followers &amp; ISR</div>
              <div
                className={`font-mono tabular-nums ${
                  grafanaMode ? "text-slate-200" : "text-slate-800 dark:text-slate-200"
                }`}
              >
                {activeCell.followerCount} replicas ·{" "}
                <span
                  className={
                    activeCell.underReplicated > 0
                      ? "text-red-500 dark:text-red-400 font-semibold"
                      : "text-emerald-500 dark:text-emerald-400 font-medium"
                  }
                >
                  {activeCell.underReplicated > 0
                    ? `${activeCell.underReplicated} under-replicated`
                    : "All In-Sync"}
                </span>
              </div>
            </div>

            <div>
              <div className={`text-[11px] ${mutedText}`}>Shard Load &amp; Lag</div>
              <div
                className={`font-mono tabular-nums ${
                  grafanaMode ? "text-slate-200" : "text-slate-800 dark:text-slate-200"
                }`}
              >
                {activeCell.throughputKeps.toLocaleString()}K eps · {activeCell.isrLagMsgs} msgs lag
              </div>
            </div>
          </div>

          {nodes.length > 1 && activeCell.skewPct > 4 && (
            <button
              onClick={() => handleTransferSingleShard(activeCell)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Shift Excess Leaders
            </button>
          )}
        </div>
      )}

      {/* Optional Gemini Fast Triage Output */}
      {triageError && (
        <div className="px-5 py-3 border-t border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{triageError}</span>
          <button
            onClick={() => setTriageError(null)}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {triageResult && (
        <div
          className={`px-5 py-4 border-t ${borderDiv} ${
            grafanaMode ? "bg-[#111217] text-slate-200" : "bg-white dark:bg-slate-900"
          }`}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className={`text-[11px] font-mono tabular-nums ${mutedText}`}>
              Partition Skew Diagnostic · {triageResult.model} · {triageResult.latencyMs} ms
            </span>
            <button
              onClick={() => setTriageResult(null)}
              className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <MarkdownView content={triageResult.text} compact />
        </div>
      )}
    </div>
  );
};
