import React, { useState } from "react";
import {
  Brain,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Printer,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  ChatMessage,
  GeminiMode,
  SavedReport,
} from "../types/analytics";
import {
  callGenerateReport,
  downloadCsv,
  downloadJson,
  downloadMarkdown,
} from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";
import { GeminiChatPanel } from "./GeminiChatPanel";

interface ReportsAndAiViewProps {
  reports: SavedReport[];
  onAddReport: (report: SavedReport) => void;
  onDeleteReport: (id: string) => void;
  platformSnapshot: Record<string, unknown>;
  metricsSummary: SavedReport["metricsSnapshot"];
  chatMessages: ChatMessage[];
  onAddChatMessage: (msg: ChatMessage) => void;
  onClearChat: () => void;
}

const REPORT_TEMPLATES = [
  "Full Enterprise Executive Brief",
  "Real-Time Stream SLA & Incident Audit",
  "Predictive Forecast & Capacity Plan",
  "Big Data Governance & Storage Cost Optimization",
];

export const ReportsAndAiView: React.FC<ReportsAndAiViewProps> = ({
  reports,
  onAddReport,
  onDeleteReport,
  platformSnapshot,
  metricsSummary,
  chatMessages,
  onAddChatMessage,
  onClearChat,
}) => {
  const [reportType, setReportType] = useState(REPORT_TEMPLATES[0]);
  const [reportMode, setReportMode] = useState<GeminiMode>("high_thinking");
  const [customFocus, setCustomFocus] = useState("");
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string>(reports[0]?.id ?? "");

  const activeReport = reports.find((r) => r.id === selectedReportId) ?? reports[0] ?? null;

  async function handleGenerateReport() {
    setErrorMsg(null);
    setGenerating(true);
    try {
      const res = await callGenerateReport({
        reportType,
        mode: reportMode,
        snapshot: platformSnapshot,
        customFocus: customFocus.trim() || undefined,
      });

      const newReport: SavedReport = {
        id: `rep-${Date.now()}`,
        title: `${reportType} — ${new Date().toLocaleDateString()}`,
        reportType,
        createdAt: new Date().toLocaleString(),
        model: res.model,
        mode: res.mode,
        latencyMs: res.latencyMs,
        markdown: res.text,
        metricsSnapshot: { ...metricsSummary },
      };

      onAddReport(newReport);
      setSelectedReportId(newReport.id);
      setCustomFocus("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to generate report.");
    } finally {
      setGenerating(false);
    }
  }

  function handleExportMarkdown() {
    if (!activeReport) return;
    const header = `# ${activeReport.title}\nGenerated: ${activeReport.createdAt} | Engine: ${activeReport.model}\n\n`;
    downloadMarkdown(
      `${activeReport.id}.md`,
      header + activeReport.markdown
    );
  }

  function handleExportJson() {
    if (!activeReport) return;
    downloadJson(`${activeReport.id}.json`, activeReport);
  }

  function handleExportCsv() {
    if (!activeReport) return;
    downloadCsv(
      `${activeReport.id}_summary.csv`,
      ["report_id", "title", "created_at", "model", "events_per_sec_m", "p99_latency_ms", "storage_tb", "active_anomalies", "model_r2"],
      [
        {
          report_id: activeReport.id,
          title: activeReport.title,
          created_at: activeReport.createdAt,
          model: activeReport.model,
          events_per_sec_m: activeReport.metricsSnapshot.eventsPerSec,
          p99_latency_ms: activeReport.metricsSnapshot.p99LatencyMs,
          storage_tb: activeReport.metricsSnapshot.totalStorageTb,
          active_anomalies: activeReport.metricsSnapshot.activeAnomalies,
          model_r2: activeReport.metricsSnapshot.modelR2,
        },
      ]
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 no-print">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Gemini Executive Reports & AI Workbench
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Synthesize data-grounded executive reports from live cluster metrics and export as Markdown, JSON, CSV, or Print PDF
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 no-print">
          {errorMsg}
        </div>
      )}

      {/* Report Generator Controls */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-4 space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Report Scope
            </label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {REPORT_TEMPLATES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Custom Focus (Optional)
            </label>
            <input
              type="text"
              value={customFocus}
              onChange={(e) => setCustomFocus(e.target.value)}
              placeholder="e.g., Q4 budget risk, EU-Central failover readiness..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Gemini Tier
            </label>
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg">
              <button
                onClick={() => setReportMode("high_thinking")}
                className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                  reportMode === "high_thinking"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-500"
                }`}
                title="Gemini 4 Hydrogen (ThinkingLevel.HIGH)"
              >
                <Brain className="w-3 h-3 text-blue-600" />
                Deep
              </button>
              <button
                onClick={() => setReportMode("low_latency")}
                className={`flex-1 inline-flex items-center justify-center gap-1 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                  reportMode === "low_latency"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-500"
                }`}
                title="Gemini 3.5 Flash-Lite (Fast)"
              >
                <Zap className="w-3 h-3 text-blue-600" />
                Fast
              </button>
            </div>
          </div>

          <div className="md:col-span-2">
            <button
              onClick={handleGenerateReport}
              disabled={generating}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {generating ? "Generating..." : "Build Report"}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: Report Viewer + Multi-Turn Chatbot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Saved Reports & Active Report Document */}
        <div className="xl:col-span-7 space-y-4">
          {reports.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-print">
              {reports.map((r) => (
                <button
                  key={r.id}
                  onClick={() => setSelectedReportId(r.id)}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeReport?.id === r.id
                      ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium"
                      : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {r.reportType} · {r.createdAt.split(",")[0]}
                </button>
              ))}
            </div>
          )}

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {activeReport ? (
              <>
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {activeReport.title}
                    </h2>
                    <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                      {activeReport.createdAt} · {activeReport.model} · {activeReport.latencyMs} ms
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 no-print">
                    <button
                      onClick={handleExportMarkdown}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      MD
                    </button>
                    <button
                      onClick={handleExportJson}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <FileJson className="w-3.5 h-3.5" />
                      JSON
                    </button>
                    <button
                      onClick={handleExportCsv}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      CSV
                    </button>
                    <button
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print / PDF
                    </button>
                    <button
                      onClick={() => onDeleteReport(activeReport.id)}
                      className="p-1.5 text-slate-400 hover:text-red-500 rounded-md cursor-pointer"
                      title="Delete report"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Captured Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-5 border-b border-slate-200 dark:border-slate-800 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-950/30 font-mono tabular-nums text-xs">
                  <div className="p-3">
                    <div className="text-[10px] font-sans text-slate-500">Throughput</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeReport.metricsSnapshot.eventsPerSec.toFixed(2)}M/s
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] font-sans text-slate-500">P99 Latency</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeReport.metricsSnapshot.p99LatencyMs.toFixed(1)} ms
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] font-sans text-slate-500">Lakehouse</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeReport.metricsSnapshot.totalStorageTb.toFixed(1)} TB
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] font-sans text-slate-500">Open Alerts</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeReport.metricsSnapshot.activeAnomalies}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[10px] font-sans text-slate-500">Model R²</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeReport.metricsSnapshot.modelR2.toFixed(4)}
                    </div>
                  </div>
                </div>

                <div className="p-6 max-h-[540px] overflow-y-auto">
                  <MarkdownView content={activeReport.markdown} />
                </div>
              </>
            ) : (
              <div className="p-12 text-center space-y-3">
                <FileText className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No Executive Reports Generated Yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Select a report scope above and click Build Report. Gemini will analyze live cluster streams, dataset governance metrics, and predictive accuracy to compile an exportable brief.
                </p>
                <button
                  onClick={handleGenerateReport}
                  disabled={generating}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                >
                  <Brain className="w-3.5 h-3.5" />
                  {generating ? "Generating..." : "Generate First Executive Report"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Embedded Multi-Turn Gemini Chat */}
        <div className="xl:col-span-5 no-print">
          <GeminiChatPanel
            messages={chatMessages}
            onAddMessage={onAddChatMessage}
            onClearChat={onClearChat}
            liveContext={platformSnapshot}
          />
        </div>
      </div>
    </div>
  );
};
