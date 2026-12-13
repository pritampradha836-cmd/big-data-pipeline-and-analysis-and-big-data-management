import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Box,
  Code2,
  Database,
  FileText,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  Sun,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  ChatMessage,
  ClusterNodeTelemetry,
  ClusterRegion,
  DatasetRecord,
  PredictiveModelSummary,
  PythonScriptItem,
  SavedReport,
  StreamAnomaly,
  StreamDataPoint,
  WorkspaceId,
} from "./types/analytics";
import {
  createInitialAnomalies,
  createInitialClusterNodes,
  createInitialDatasets,
  createInitialPythonScripts,
  createInitialReports,
  createInitialStreamHistory,
} from "./lib/seedData";
import { StreamingDashboardView } from "./components/StreamingDashboardView";
import { ClusterTopology3DView } from "./components/ClusterTopology3DView";
import { DataCatalogView } from "./components/DataCatalogView";
import { PredictiveLabView } from "./components/PredictiveLabView";
import { PythonWorkbenchView } from "./components/PythonWorkbenchView";
import { ReportsAndAiView } from "./components/ReportsAndAiView";
import { GeminiChatPanel } from "./components/GeminiChatPanel";
import { ArchitectureShowcaseModal } from "./components/ArchitectureShowcaseModal";

const STORAGE_KEYS = {
  theme: "strataflux_theme_v1",
  datasets: "strataflux_datasets_v1",
  scripts: "strataflux_scripts_v1",
  reports: "strataflux_reports_v1",
  chat: "strataflux_chat_v1",
};

function loadJson<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw) as T;
  } catch {
    return fallback();
  }
}

const NAV_ITEMS: Array<{
  id: WorkspaceId;
  label: string;
  breadcrumb: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: "stream", label: "Real-Time Stream", breadcrumb: "Streaming Operations", icon: Activity },
  { id: "topology", label: "3D Topology", breadcrumb: "3D Cluster Topology", icon: Box },
  { id: "catalog", label: "Data Catalog", breadcrumb: "Lakehouse Governance", icon: Database },
  { id: "predictive", label: "Predictive Lab", breadcrumb: "Data Science & Modeling", icon: TrendingUp },
  { id: "python", label: "Python Studio", breadcrumb: "Enterprise Python Workbench", icon: Code2 },
  { id: "reports", label: "Reports & AI", breadcrumb: "Executive Reports & Gemini AI", icon: FileText },
];

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceId>("stream");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [architectureOpen, setArchitectureOpen] = useState(false);

  // Light/Dark theme state synchronized to document.documentElement
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.theme);
      return saved === "dark";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add("dark");
    else root.classList.remove("dark");
    try {
      localStorage.setItem(STORAGE_KEYS.theme, isDark ? "dark" : "light");
    } catch {
      // ignore storage quota errors
    }
  }, [isDark]);

  // Persistent Big Data State
  const [datasets, setDatasets] = useState<DatasetRecord[]>(() =>
    loadJson(STORAGE_KEYS.datasets, createInitialDatasets)
  );
  const [activeDatasetId, setActiveDatasetId] = useState<string>(
    () => datasets[0]?.id ?? "ds-clickstream-core"
  );
  const [scripts, setScripts] = useState<PythonScriptItem[]>(() =>
    loadJson(STORAGE_KEYS.scripts, createInitialPythonScripts)
  );
  const [reports, setReports] = useState<SavedReport[]>(() => {
    const stored = loadJson<SavedReport[]>(STORAGE_KEYS.reports, () => []);
    return stored.length > 0 ? stored : createInitialReports();
  });
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    loadJson(STORAGE_KEYS.chat, () => [])
  );

  // Live Streaming State
  const [isStreaming, setIsStreaming] = useState(true);
  const [targetLoadMeps, setTargetLoadMeps] = useState(2.6);
  const [streamHistory, setStreamHistory] = useState<StreamDataPoint[]>(() =>
    createInitialStreamHistory(2.6)
  );
  const [clusterNodes, setClusterNodes] = useState<ClusterNodeTelemetry[]>(createInitialClusterNodes);
  const [anomalies, setAnomalies] = useState<StreamAnomaly[]>(createInitialAnomalies);
  const [latestModel, setLatestModel] = useState<PredictiveModelSummary>({
    algorithm: "holt_winters",
    targetMetric: "eventsPerSec",
    horizonHours: 36,
    confidencePct: 95,
    rmse: 0.142,
    mae: 0.109,
    r2: 0.9312,
    psiDrift: 0.064,
    driftStatus: "Stable",
    trainedAt: "Initial",
  });
  const [lastPythonRun, setLastPythonRun] = useState<{
    scriptName: string;
    durationMs: number;
    engine: string;
  } | null>(null);

  // Persist user data changes
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.datasets, JSON.stringify(datasets));
    } catch {
      // ignore
    }
  }, [datasets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.scripts, JSON.stringify(scripts));
    } catch {
      // ignore
    }
  }, [scripts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.reports, JSON.stringify(reports.slice(0, 12)));
    } catch {
      // ignore
    }
  }, [reports]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.chat, JSON.stringify(chatMessages.slice(-40)));
    } catch {
      // ignore
    }
  }, [chatMessages]);

  // Real-Time 2-second Multi-Million Event Telemetry Loop
  useEffect(() => {
    if (!isStreaming) return;
    const timer = window.setInterval(() => {
      const now = new Date();
      const tSec = now.getTime() / 1000;
      const harmonic = Math.sin(tSec * 0.45) * 0.22 + Math.cos(tSec * 0.23) * 0.14;
      const jitter = (Math.random() - 0.5) * 0.16;
      const eps = Math.max(0.5, Number((targetLoadMeps + harmonic + jitter).toFixed(2)));
      const processed = Number((eps * (0.982 + Math.random() * 0.015)).toFixed(2));
      const p99Latency = Number((10.8 + eps * 3.25 + Math.random() * 2.1).toFixed(1));
      const backpressure = Number(Math.min(95, 7.5 + eps * 4.4 + Math.random() * 2.5).toFixed(1));

      const nextPoint: StreamDataPoint = {
        timestamp: now.toLocaleTimeString([], {
          hour12: false,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
        timeMs: now.getTime(),
        eventsPerSec: eps,
        processedPerSec: processed,
        p99LatencyMs: p99Latency,
        anomalyScore: Number((0.1 + Math.random() * 0.24).toFixed(2)),
        backpressurePct: backpressure,
        regionThroughput: {
          "us-east": Number((eps * 0.36).toFixed(2)),
          "eu-central": Number((eps * 0.27).toFixed(2)),
          "ap-south": Number((eps * 0.21).toFixed(2)),
          "us-west": Number((eps * 0.16).toFixed(2)),
        },
        regionConsumerLag: {
          "us-east": Math.max(
            180,
            Math.round(880 + eps * 280 + Math.sin(tSec * 0.52) * 240 + (Math.random() - 0.5) * 140)
          ),
          "eu-central": Math.max(
            140,
            Math.round(610 + eps * 210 + Math.cos(tSec * 0.39) * 185 + (Math.random() - 0.5) * 115)
          ),
          "ap-south": Math.max(
            110,
            Math.round(470 + eps * 165 + Math.sin(tSec * 0.61 + 1.2) * 150 + (Math.random() - 0.5) * 95)
          ),
          "us-west": Math.max(
            80,
            Math.round(290 + eps * 120 + Math.cos(tSec * 0.44 + 2.1) * 105 + (Math.random() - 0.5) * 75)
          ),
        },
      };

      setStreamHistory((prev) => [...prev.slice(-29), nextPoint]);

      setClusterNodes((prev) =>
        prev.map((node, idx) => {
          const share = (0.09 + ((idx % 3) * 0.03)) * (eps / 2.6);
          const nextEps = Math.round(node.throughputEps * 0.7 + eps * 1_000_000 * share * 0.3);
          const nextCpu = Number(
            Math.max(24, Math.min(96, 38 + (nextEps / 1_000_000) * 44 + (Math.random() - 0.5) * 3.5)).toFixed(1)
          );
          const nextLag = Math.max(
            60,
            Math.round(node.partitionLag * 0.8 + (nextCpu > 78 ? 1600 : 280) * 0.2 + (Math.random() - 0.5) * 70)
          );
          const nextStatus: ClusterNodeTelemetry["status"] =
            nextCpu >= 88 ? "Degraded" : nextCpu >= 76 ? "Elevated" : "Nominal";
          return {
            ...node,
            throughputEps: nextEps,
            cpuPct: nextCpu,
            latencyMs: Number((8.5 + nextCpu * 0.14).toFixed(1)),
            partitionLag: nextLag,
            status: nextStatus,
          };
        })
      );
    }, 2000);

    return () => window.clearInterval(timer);
  }, [isStreaming, targetLoadMeps]);

  const handleInjectBurst = useCallback(() => {
    const now = new Date();
    const spikeEps = Number((targetLoadMeps + 1.85).toFixed(2));
    const spikeLatency = Number((38.4 + Math.random() * 14).toFixed(1));
    const regions: ClusterRegion[] = ["us-east", "eu-central", "ap-south", "us-west"];
    const region = regions[Math.floor(Math.random() * regions.length)];

    const burstPoint: StreamDataPoint = {
      timestamp: now.toLocaleTimeString([], {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      timeMs: now.getTime(),
      eventsPerSec: spikeEps,
      processedPerSec: Number((spikeEps * 0.91).toFixed(2)),
      p99LatencyMs: spikeLatency,
      anomalyScore: 0.92,
      backpressurePct: 74.5,
      regionThroughput: {
        "us-east": Number((spikeEps * 0.42).toFixed(2)),
        "eu-central": Number((spikeEps * 0.24).toFixed(2)),
        "ap-south": Number((spikeEps * 0.2).toFixed(2)),
        "us-west": Number((spikeEps * 0.14).toFixed(2)),
      },
      regionConsumerLag: {
        "us-east": region === "us-east" ? 4480 : 1420,
        "eu-central": region === "eu-central" ? 3960 : 1080,
        "ap-south": region === "ap-south" ? 3640 : 840,
        "us-west": region === "us-west" ? 3290 : 590,
      },
    };

    setStreamHistory((prev) => [...prev.slice(-29), burstPoint]);

    setClusterNodes((prev) =>
      prev.map((n) =>
        n.region === region
          ? {
              ...n,
              cpuPct: 91.4,
              latencyMs: spikeLatency,
              partitionLag: n.partitionLag + 4200,
              status: "Degraded",
            }
          : n
      )
    );

    const newAnomaly: StreamAnomaly = {
      id: `ANM-${Math.floor(9100 + Math.random() * 899)}`,
      timestamp: now.toLocaleTimeString([], { hour12: false }),
      region,
      partition: `kafka-p${Math.floor(100 + Math.random() * 899)}`,
      metric: "Burst Throughput & P99 Latency Spike",
      observed: spikeLatency,
      expected: 17.5,
      zScore: Number((3.1 + Math.random() * 1.1).toFixed(2)),
      severity: "Critical",
      status: "Open",
    };

    setAnomalies((prev) => [newAnomaly, ...prev.slice(0, 14)]);
  }, [targetLoadMeps]);

  const handleRunStressDemo = useCallback(() => {
    setWorkspace("stream");
    setIsStreaming(true);
    setTargetLoadMeps(3.5);
    handleInjectBurst();
  }, [handleInjectBurst]);

  const handleUpdateAnomaly = useCallback((id: string, patch: Partial<StreamAnomaly>) => {
    setAnomalies((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }, []);

  const handleAddDataset = useCallback((ds: DatasetRecord) => {
    setDatasets((prev) => [ds, ...prev]);
  }, []);

  const handleUpdateDataset = useCallback((id: string, patch: Partial<DatasetRecord>) => {
    setDatasets((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }, []);

  const handleDeleteDataset = useCallback((id: string) => {
    setDatasets((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (next.length > 0) setActiveDatasetId(next[0].id);
      return next;
    });
  }, []);

  const handleSaveScript = useCallback((script: PythonScriptItem) => {
    setScripts((prev) => prev.map((s) => (s.id === script.id ? script : s)));
  }, []);

  const handleCreateScript = useCallback((script: PythonScriptItem) => {
    setScripts((prev) => [script, ...prev]);
  }, []);

  const handleDeleteScript = useCallback((id: string) => {
    setScripts((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleAddReport = useCallback((rep: SavedReport) => {
    setReports((prev) => [rep, ...prev]);
  }, []);

  const handleDeleteReport = useCallback((id: string) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const handleAddChatMessage = useCallback((msg: ChatMessage) => {
    setChatMessages((prev) => [...prev, msg]);
  }, []);

  const handleClearChat = useCallback(() => {
    setChatMessages([]);
  }, []);

  const latestPoint = streamHistory[streamHistory.length - 1];
  const totalStorageTb = useMemo(
    () => datasets.reduce((sum, d) => sum + d.sizeTb, 0),
    [datasets]
  );
  const openAnomalyCount = useMemo(
    () => anomalies.filter((a) => a.status !== "Resolved").length,
    [anomalies]
  );

  const metricsSummary: SavedReport["metricsSnapshot"] = useMemo(
    () => ({
      eventsPerSec: latestPoint?.eventsPerSec ?? targetLoadMeps,
      p99LatencyMs: latestPoint?.p99LatencyMs ?? 16.4,
      totalStorageTb,
      activeAnomalies: openAnomalyCount,
      modelR2: latestModel.r2,
    }),
    [latestPoint, targetLoadMeps, totalStorageTb, openAnomalyCount, latestModel.r2]
  );

  const platformSnapshot = useMemo(
    () => ({
      liveStream: {
        eventsPerSecMillions: latestPoint?.eventsPerSec,
        processedPerSecMillions: latestPoint?.processedPerSec,
        p99LatencyMs: latestPoint?.p99LatencyMs,
        backpressurePct: latestPoint?.backpressurePct,
        regionThroughput: latestPoint?.regionThroughput,
      },
      clusterSummary: {
        totalNodes: clusterNodes.length,
        degradedNodes: clusterNodes.filter((n) => n.status === "Degraded").map((n) => n.name),
        elevatedNodes: clusterNodes.filter((n) => n.status === "Elevated").map((n) => n.name),
        totalPartitionLag: clusterNodes.reduce((s, n) => s + n.partitionLag, 0),
      },
      openAnomalies: anomalies.filter((a) => a.status !== "Resolved").slice(0, 5),
      lakehouseCatalog: datasets.map((d) => ({
        name: d.name,
        tier: d.tier,
        format: d.format,
        sizeTb: d.sizeTb,
        partitions: d.partitions,
        qualityScore: d.qualityScore,
      })),
      predictiveModel: latestModel,
      lastPythonRun,
    }),
    [latestPoint, clusterNodes, anomalies, datasets, latestModel, lastPythonRun]
  );

  const currentNav = NAV_ITEMS.find((n) => n.id === workspace)!;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
        />
      )}

      {/* Left Sidebar Navigation (248px) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-62 shrink-0 flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-transform duration-200 lg:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setWorkspace("stream")}
            className="text-base font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            StrataFlux
          </button>
          <button
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = workspace === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setWorkspace(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quiet Sidebar Summary */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs space-y-2">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Live Stream</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {(latestPoint?.eventsPerSec ?? 0).toFixed(2)}M/s
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Lakehouse</span>
            <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
              {totalStorageTb.toFixed(1)} TB
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span>Gemini Engine</span>
            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
              Free Tier Active
            </span>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Contextual Breadcrumb on left, Primary Action + Theme Toggle on right */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 flex items-center justify-between gap-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs truncate">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">StrataFlux</span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNav.breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setArchitectureOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span className="hidden sm:inline">Architecture</span>
            </button>

            <button
              onClick={() => setIsDark((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setChatDrawerOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Ask Gemini AI
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main
          className={
            workspace === "topology"
              ? "flex-1 relative overflow-hidden"
              : "flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto"
          }
        >
          {workspace === "stream" && (
            <StreamingDashboardView
              streamHistory={streamHistory}
              anomalies={anomalies}
              nodes={clusterNodes}
              isStreaming={isStreaming}
              onToggleStreaming={() => setIsStreaming((s) => !s)}
              targetLoadMeps={targetLoadMeps}
              onChangeTargetLoad={setTargetLoadMeps}
              onInjectBurst={handleInjectBurst}
              onUpdateAnomaly={handleUpdateAnomaly}
            />
          )}

          {workspace === "topology" && (
            <ClusterTopology3DView
              nodes={clusterNodes}
              liveThroughputMeps={latestPoint?.eventsPerSec ?? targetLoadMeps}
              isStreaming={isStreaming}
            />
          )}

          {workspace === "catalog" && (
            <DataCatalogView
              datasets={datasets}
              activeDatasetId={activeDatasetId}
              onSelectDataset={setActiveDatasetId}
              onAddDataset={handleAddDataset}
              onUpdateDataset={handleUpdateDataset}
              onDeleteDataset={handleDeleteDataset}
            />
          )}

          {workspace === "predictive" && (
            <PredictiveLabView
              datasets={datasets}
              activeDatasetId={activeDatasetId}
              onSelectDataset={setActiveDatasetId}
              streamHistory={streamHistory}
              onModelUpdated={setLatestModel}
            />
          )}

          {workspace === "python" && (
            <PythonWorkbenchView
              scripts={scripts}
              datasets={datasets}
              onSaveScript={handleSaveScript}
              onCreateScript={handleCreateScript}
              onDeleteScript={handleDeleteScript}
              onLastRunUpdated={setLastPythonRun}
            />
          )}

          {workspace === "reports" && (
            <ReportsAndAiView
              reports={reports}
              onAddReport={handleAddReport}
              onDeleteReport={handleDeleteReport}
              platformSnapshot={platformSnapshot}
              metricsSummary={metricsSummary}
              chatMessages={chatMessages}
              onAddChatMessage={handleAddChatMessage}
              onClearChat={handleClearChat}
            />
          )}
        </main>
      </div>

      {/* Global Slide-Over Gemini Assistant Drawer */}
      {chatDrawerOpen && (
        <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md shadow-2xl">
          <GeminiChatPanel
            messages={chatMessages}
            onAddMessage={handleAddChatMessage}
            onClearChat={handleClearChat}
            liveContext={platformSnapshot}
            isDrawer
            onCloseDrawer={() => setChatDrawerOpen(false)}
          />
        </div>
      )}

      {/* System Architecture & Portfolio Walkthrough Modal */}
      <ArchitectureShowcaseModal
        open={architectureOpen}
        onClose={() => setArchitectureOpen(false)}
        onNavigate={setWorkspace}
        onRunStressDemo={handleRunStressDemo}
        liveStats={{
          eventsPerSec: latestPoint?.eventsPerSec ?? targetLoadMeps,
          p99LatencyMs: latestPoint?.p99LatencyMs ?? 16.4,
          totalStorageTb,
          nodeCount: clusterNodes.length,
          modelR2: latestModel.r2,
        }}
      />
    </div>
  );
}
