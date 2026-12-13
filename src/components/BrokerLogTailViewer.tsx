import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Pause,
  Play,
  Search,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type {
  ClusterNodeTelemetry,
  ClusterRegion,
  StreamAnomaly,
  StreamDataPoint,
} from "../types/analytics";
import type { TelemetryPalette } from "../lib/telemetryThemes";

type LogLevel = "INFO" | "WARN" | "ERROR";
type LogStream = "stdout" | "stderr";

interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  stream: LogStream;
  region: ClusterRegion;
  broker: string;
  component: string;
  message: string;
  stackTrace?: string[];
}

interface BrokerLogTailViewerProps {
  streamHistory: StreamDataPoint[];
  nodes: ClusterNodeTelemetry[];
  anomalies: StreamAnomaly[];
  selectedRegion: "all" | ClusterRegion;
  isStreaming: boolean;
  grafanaMode?: boolean;
  neonGlow?: boolean;
  palette?: TelemetryPalette;
}

const REGION_BROKER_MAP: Record<ClusterRegion, string> = {
  "us-east": "kafka-use1-b01",
  "eu-central": "kafka-euc1-b02",
  "ap-south": "kafka-aps1-b03",
  "us-west": "kafka-usw2-b04",
};

const MAX_LOG_ENTRIES = 200;

function formatLogTime(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const millis = String(d.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${millis}`;
}

function buildInitialLogs(
  nodes: ClusterNodeTelemetry[],
  anomalies: StreamAnomaly[],
  latest?: StreamDataPoint
): LogEntry[] {
  const baseTime = latest?.timeMs ?? Date.now();
  const entries: LogEntry[] = [];
  let seq = 1;

  nodes.slice(0, 6).forEach((node, idx) => {
    const ts = formatLogTime(baseTime - (12 - idx * 2) * 1000);
    entries.push({
      id: `init-${seq++}`,
      timestamp: ts,
      level: node.status === "Degraded" ? "ERROR" : node.cpuPct > 78 ? "WARN" : "INFO",
      stream: node.status === "Degraded" ? "stderr" : "stdout",
      region: node.region,
      broker: REGION_BROKER_MAP[node.region],
      component: node.name,
      message:
        node.status === "Degraded"
          ? `PartitionReplicaFetcher stalled on ${node.name} (lag=${node.partitionLag} msgs, cpu=${node.cpuPct}%)`
          : `Committed offset batch on ${node.name} throughput=${Math.round(node.throughputEps / 1000)}k eps latency=${node.latencyMs.toFixed(1)}ms lag=${node.partitionLag}`,
      stackTrace:
        node.status === "Degraded"
          ? [
              `org.apache.kafka.common.errors.NotEnoughReplicasAfterAppendException: ISR shrink on ${REGION_BROKER_MAP[node.region]}`,
              `  at kafka.cluster.Partition.appendRecordsToLeader(Partition.scala:1142)`,
              `  at io.strataflux.ingest.DeltaBatchCommitter.flushWindow(DeltaBatchCommitter.java:218)`,
              `  Caused by: java.net.SocketTimeoutException: ack wait exceeded ${node.latencyMs.toFixed(0)}ms SLA`,
            ]
          : undefined,
    });
  });

  anomalies.slice(0, 3).forEach((anom, idx) => {
    entries.push({
      id: `anom-init-${anom.id}`,
      timestamp: formatLogTime(baseTime - (3 - idx) * 1000),
      level: anom.severity === "Critical" ? "ERROR" : "WARN",
      stream: anom.severity === "Critical" ? "stderr" : "stdout",
      region: anom.region,
      broker: REGION_BROKER_MAP[anom.region],
      component: anom.partition,
      message: `${anom.metric} excursion detected: observed=${anom.observed.toLocaleString()} expected=${anom.expected.toLocaleString()} (z=+${anom.zScore.toFixed(2)}σ)`,
      stackTrace:
        anom.severity === "Critical"
          ? [
              `io.strataflux.ingest.IngestionException: ${anom.metric} exceeded z-score guard (+${anom.zScore.toFixed(2)}σ) on ${anom.partition}`,
              `  at io.strataflux.stream.ZScoreGuardOperator.processRecord(ZScoreGuardOperator.java:149)`,
              `  at io.strataflux.stream.KafkaPartitionConsumer.pollAndDispatch(KafkaPartitionConsumer.java:304)`,
              `  Action: Offset checkpoint fenced; dead-letter topic dlt.${anom.region}.ingest active`,
            ]
          : undefined,
    });
  });

  return entries.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export const BrokerLogTailViewer: React.FC<BrokerLogTailViewerProps> = ({
  streamHistory,
  nodes,
  anomalies,
  selectedRegion,
  isStreaming,
  grafanaMode = false,
  neonGlow = false,
  palette,
}) => {
  const [logs, setLogs] = useState<LogEntry[]>(() =>
    buildInitialLogs(nodes, anomalies, streamHistory[streamHistory.length - 1])
  );
  const [levelFilter, setLevelFilter] = useState<"ALL" | LogLevel>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [tailPaused, setTailPaused] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);

  const lastTickRef = useRef<number>(streamHistory[streamHistory.length - 1]?.timeMs ?? 0);
  const seenAnomalyIdsRef = useRef<Set<string>>(new Set(anomalies.map((a) => a.id)));
  const seqRef = useRef<number>(100);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Append real-time broker stdout & ingestion exceptions on each live telemetry tick
  useEffect(() => {
    const latest = streamHistory[streamHistory.length - 1];
    if (!latest || latest.timeMs === lastTickRef.current) return;
    lastTickRef.current = latest.timeMs;

    if (!isStreaming || tailPaused) return;

    const batch: LogEntry[] = [];
    const activeNodes = nodes.length > 0 ? nodes : [];
    const rotatedNode =
      activeNodes.length > 0 ? activeNodes[seqRef.current % activeNodes.length] : undefined;

    if (rotatedNode) {
      const partitionNum = (seqRef.current * 7) % 128;
      const offsetId = 94_200_000 + seqRef.current * 1_840;
      batch.push({
        id: `log-${seqRef.current++}`,
        timestamp: formatLogTime(latest.timeMs),
        level: "INFO",
        stream: "stdout",
        region: rotatedNode.region,
        broker: REGION_BROKER_MAP[rotatedNode.region],
        component: `${rotatedNode.name}[p-${String(partitionNum).padStart(2, "0")}]`,
        message: `offset_commit=${offsetId} batch_eps=${latest.eventsPerSec.toFixed(2)}M delta_committed=${latest.processedPerSec.toFixed(2)}M p99=${latest.p99LatencyMs.toFixed(1)}ms cpu=${rotatedNode.cpuPct}%`,
      });
    }

    // Warn on elevated consumer lag or backpressure
    const highLagRegions = (Object.entries(latest.regionConsumerLag) as Array<[ClusterRegion, number]>).filter(
      ([, lag]) => lag >= 1950
    );
    if (highLagRegions.length > 0) {
      const [lagRegion, lagVal] = highLagRegions[seqRef.current % highLagRegions.length];
      batch.push({
        id: `log-${seqRef.current++}`,
        timestamp: formatLogTime(latest.timeMs + 42),
        level: lagVal >= 2500 ? "ERROR" : "WARN",
        stream: lagVal >= 2500 ? "stderr" : "stdout",
        region: lagRegion,
        broker: REGION_BROKER_MAP[lagRegion],
        component: "ConsumerGroupCoordinator",
        message:
          lagVal >= 2500
            ? `CommitFailedException: consumer lag ${lagVal.toLocaleString()} msgs breached 2,500 SLA on ${lagRegion}`
            : `BackpressureThrottle: consumer lag rising (${lagVal.toLocaleString()} msgs) backpressure=${latest.backpressurePct.toFixed(1)}%`,
        stackTrace:
          lagVal >= 2500
            ? [
                `org.apache.kafka.clients.consumer.CommitFailedException: Offset commit cannot be completed since group rebalance triggered`,
                `  at org.apache.kafka.clients.consumer.internals.ConsumerCoordinator.sendOffsetCommitRequest(ConsumerCoordinator.java:1244)`,
                `  at io.strataflux.ingest.StreamMicroBatchSink.commitOffsets(StreamMicroBatchSink.java:187)`,
                `  Context: region=${lagRegion} lag=${lagVal} msgs backpressure=${latest.backpressurePct.toFixed(1)}%`,
              ]
            : undefined,
      });
    }

    // Emit concrete ingestion exception when throughput spikes > 3.0M/s
    if (latest.eventsPerSec > 3.0) {
      const spikeRegion: ClusterRegion = rotatedNode?.region ?? "us-east";
      const droppedK = Math.max(
        12,
        Math.round((latest.eventsPerSec - latest.processedPerSec) * 1000)
      );
      batch.push({
        id: `log-${seqRef.current++}`,
        timestamp: formatLogTime(latest.timeMs + 88),
        level: "ERROR",
        stream: "stderr",
        region: spikeRegion,
        broker: REGION_BROKER_MAP[spikeRegion],
        component: "DeltaIngestionPipeline",
        message: `BurstOverflowException: ingress ${latest.eventsPerSec.toFixed(2)}M/s exceeded 3.0M/s watermark; rerouted ${droppedK}k events to DLT`,
        stackTrace: [
          `io.strataflux.ingest.BurstOverflowException: RingBuffer saturated at ${latest.eventsPerSec.toFixed(2)}M events/sec`,
          `  at io.strataflux.ingest.DisruptorIngressHandler.onEvent(DisruptorIngressHandler.java:93)`,
          `  at io.delta.tables.DeltaWriteExecutor.appendMicroBatch(DeltaWriteExecutor.scala:412)`,
          `  Mitigation: Spill-to-NVMe buffer enabled; p99=${latest.p99LatencyMs.toFixed(1)}ms backpressure=${latest.backpressurePct.toFixed(1)}%`,
        ],
      });
    }

    // Emit any newly triggered anomalies
    for (const anom of anomalies) {
      if (!seenAnomalyIdsRef.current.has(anom.id)) {
        seenAnomalyIdsRef.current.add(anom.id);
        batch.push({
          id: `log-anom-${anom.id}-${seqRef.current++}`,
          timestamp: formatLogTime(latest.timeMs + 125),
          level: anom.severity === "Critical" ? "ERROR" : "WARN",
          stream: anom.severity === "Critical" ? "stderr" : "stdout",
          region: anom.region,
          broker: REGION_BROKER_MAP[anom.region],
          component: anom.partition,
          message: `AnomalyTrigger[${anom.id}] ${anom.metric}: observed=${anom.observed.toLocaleString()} vs expected=${anom.expected.toLocaleString()} (+${anom.zScore.toFixed(2)}σ)`,
          stackTrace: [
            `io.strataflux.detector.AnomalyException: ${anom.metric} breached ±2.2σ guardrail on ${anom.partition}`,
            `  at io.strataflux.detector.StreamingZScoreEngine.evaluate(StreamingZScoreEngine.java:204)`,
            `  at io.strataflux.telemetry.IncidentDispatcher.emit(IncidentDispatcher.java:68)`,
            `  State: severity=${anom.severity} region=${anom.region} triage=pending`,
          ],
        });
      }
    }

    if (batch.length > 0) {
      setLogs((prev) => [...prev, ...batch].slice(-MAX_LOG_ENTRIES));
    }
  }, [streamHistory, nodes, anomalies, isStreaming, tailPaused]);

  const scopedLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((entry) => {
      if (selectedRegion !== "all" && entry.region !== selectedRegion) return false;
      if (levelFilter !== "ALL" && entry.level !== levelFilter) return false;
      if (q) {
        const haystack =
          `${entry.broker} ${entry.region} ${entry.component} ${entry.message} ${entry.level} ${entry.stackTrace?.join(" ") ?? ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [logs, selectedRegion, levelFilter, searchQuery]);

  const counts = useMemo(() => {
    const regionOnly =
      selectedRegion === "all" ? logs : logs.filter((e) => e.region === selectedRegion);
    return {
      all: regionOnly.length,
      info: regionOnly.filter((e) => e.level === "INFO").length,
      warn: regionOnly.filter((e) => e.level === "WARN").length,
      error: regionOnly.filter((e) => e.level === "ERROR").length,
    };
  }, [logs, selectedRegion]);

  // Auto-scroll to bottom when following tail
  useEffect(() => {
    if (!autoFollow || !viewportRef.current) return;
    viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
  }, [scopedLogs, autoFollow]);

  function handleScroll() {
    const el = viewportRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom > 28 && autoFollow) {
      setAutoFollow(false);
    } else if (distanceFromBottom <= 16 && !autoFollow) {
      setAutoFollow(true);
    }
  }

  function handleJumpToLatest() {
    setAutoFollow(true);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
    }
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function formatPlainText(entries: LogEntry[]): string {
    return entries
      .map((e) => {
        const base = `${e.timestamp} [${e.level}] [${e.stream}] ${e.broker}/${e.component} - ${e.message}`;
        return e.stackTrace ? `${base}\n${e.stackTrace.join("\n")}` : base;
      })
      .join("\n");
  }

  async function handleCopyLogs() {
    if (scopedLogs.length === 0) return;
    try {
      await navigator.clipboard.writeText(formatPlainText(scopedLogs));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable in restricted iframe contexts
    }
  }

  function handleDownloadLog() {
    if (scopedLogs.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    const blob = new Blob([formatPlainText(scopedLogs)], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `strataflux_broker_tail_${selectedRegion}_${stamp}.log`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const panelClass = grafanaMode
    ? "border-[#22252b] bg-[#111217]"
    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900";
  const borderClass = grafanaMode
    ? "border-[#22252b]"
    : "border-slate-200 dark:border-slate-800";
  const subtleBtn = grafanaMode
    ? "border-[#2b303b] bg-[#181b22] hover:bg-[#222631] text-slate-200"
    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200";
  const segmentedTrack = grafanaMode
    ? "bg-[#0d0f14] border-[#22252b]"
    : "bg-slate-100 dark:bg-slate-950 border-slate-200 dark:border-slate-800";

  const infoColor = grafanaMode && palette ? palette.ingested : "#38bdf8";
  const warnColor = grafanaMode && palette ? palette.brokers["ap-south"] : "#fbbf24";
  const errorColor = grafanaMode && palette ? palette.slaLine : "#f87171";

  return (
    <section
      aria-label="Real-Time Broker Tail Log Stream Viewer"
      className={`border rounded-xl overflow-hidden transition-colors ${panelClass}`}
    >
      {/* Header & Controls */}
      <div className={`px-5 py-4 border-b space-y-3 ${borderClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Terminal
                className="w-4 h-4 shrink-0 text-slate-600 dark:text-slate-300"
                style={grafanaMode && palette ? { color: palette.kpiAccent } : undefined}
              />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Real-Time Broker Tail Log Stream (stdout & Ingestion Exceptions)
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {selectedRegion === "all" ? "All regional brokers" : REGION_BROKER_MAP[selectedRegion]} ·{" "}
              {scopedLogs.length} / {counts.all} lines · {counts.error} exceptions ·{" "}
              {isStreaming && !tailPaused ? "Tailing live" : "Tail paused"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setTailPaused((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${subtleBtn}`}
            >
              {tailPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {tailPaused ? "Resume Tail" : "Pause Tail"}
            </button>

            <button
              onClick={handleJumpToLatest}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoFollow
                  ? grafanaMode
                    ? "border-[#2b303b] bg-[#222631] text-slate-100"
                    : "border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  : subtleBtn
              }`}
              title="Follow newest log lines"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              {autoFollow ? "Following" : "Jump to Latest"}
            </button>

            <button
              onClick={handleCopyLogs}
              disabled={scopedLogs.length === 0}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>

            <button
              onClick={handleDownloadLog}
              disabled={scopedLogs.length === 0}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
            >
              <Download className="w-3.5 h-3.5" />
              Export .log
            </button>

            <button
              onClick={() => {
                setLogs([]);
                setExpandedIds({});
              }}
              disabled={logs.length === 0}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${subtleBtn}`}
              title="Clear log buffer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={`flex flex-wrap items-center gap-1 p-1 border rounded-lg ${segmentedTrack}`}>
            {(
              [
                { id: "ALL", label: `All (${counts.all})` },
                { id: "INFO", label: `stdout (${counts.info})` },
                { id: "WARN", label: `WARN (${counts.warn})` },
                { id: "ERROR", label: `Exceptions (${counts.error})` },
              ] as const
            ).map((tab) => {
              const active = levelFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setLevelFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    active
                      ? grafanaMode
                        ? "bg-[#222631] text-slate-100 shadow-xs"
                        : "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter broker, partition, or exception..."
              aria-label="Filter broker tail logs"
              className={`w-full pl-8 pr-8 py-1.5 text-xs font-mono rounded-lg border outline-none transition-colors ${
                grafanaMode
                  ? "border-[#2b303b] bg-[#0b0c10] text-slate-100 placeholder:text-slate-500 focus:border-slate-500"
                  : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500"
              }`}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Monospace Terminal Log Viewport */}
      <div
        ref={viewportRef}
        onScroll={handleScroll}
        className={`h-72 overflow-y-auto font-mono text-[11.5px] leading-relaxed ${
          grafanaMode ? "bg-[#08090d] text-slate-200" : "bg-slate-950 text-slate-200"
        }`}
      >
        {scopedLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center px-6 text-center text-slate-400">
            <p className="text-xs font-medium text-slate-300">
              No log lines match the active filter.
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {logs.length === 0
                ? "Buffer cleared. New broker stdout and exception events will stream here automatically."
                : "Try switching severity level or clearing the search query."}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {scopedLogs.map((entry) => {
              const hasTrace = Boolean(entry.stackTrace && entry.stackTrace.length > 0);
              const isExpanded = Boolean(expandedIds[entry.id]);
              const levelColor =
                entry.level === "ERROR"
                  ? errorColor
                  : entry.level === "WARN"
                    ? warnColor
                    : infoColor;

              return (
                <div
                  key={entry.id}
                  className={`transition-colors ${
                    entry.level === "ERROR"
                      ? "bg-red-950/20 hover:bg-red-950/30"
                      : entry.level === "WARN"
                        ? "bg-amber-950/10 hover:bg-amber-950/20"
                        : "hover:bg-white/[0.03]"
                  }`}
                >
                  <div
                    onClick={hasTrace ? () => toggleExpanded(entry.id) : undefined}
                    className={`flex items-start gap-2.5 px-4 py-1.5 ${
                      hasTrace ? "cursor-pointer" : ""
                    }`}
                  >
                    <span className="w-3.5 pt-0.5 text-slate-500 shrink-0">
                      {hasTrace ? (
                        isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )
                      ) : null}
                    </span>
                    <span className="text-slate-500 tabular-nums shrink-0">{entry.timestamp}</span>
                    <span
                      className="font-semibold w-12 shrink-0"
                      style={{
                        color: levelColor,
                        textShadow:
                          neonGlow && entry.level === "ERROR"
                            ? `0 0 8px ${errorColor}88`
                            : undefined,
                      }}
                    >
                      {entry.level}
                    </span>
                    <span className="text-slate-500 w-12 shrink-0">{entry.stream}</span>
                    <span className="text-slate-400 shrink-0 hidden sm:inline">
                      {entry.broker}
                    </span>
                    <span className="text-slate-300 shrink-0 hidden md:inline">
                      {entry.component}
                    </span>
                    <span className="text-slate-100 break-words min-w-0 flex-1">
                      {entry.message}
                    </span>
                  </div>

                  {hasTrace && isExpanded && entry.stackTrace && (
                    <div className="px-10 pb-2.5 pt-1 text-[11px] text-red-200/90 bg-black/40 border-t border-white/[0.05] space-y-0.5 overflow-x-auto">
                      {entry.stackTrace.map((line, i) => (
                        <div key={i} className="whitespace-pre">
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
