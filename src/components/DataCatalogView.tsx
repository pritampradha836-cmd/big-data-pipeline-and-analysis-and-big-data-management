import React, { useRef, useState } from "react";
import {
  Brain,
  Database,
  Download,
  FileUp,
  Layers,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from "lucide-react";
import type { DatasetRecord } from "../types/analytics";
import { parseCsvText, profileRows } from "../lib/dataScienceMath";
import { callDeepAnalysis, callFastTriage, downloadCsv } from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";

interface DataCatalogViewProps {
  datasets: DatasetRecord[];
  activeDatasetId: string;
  onSelectDataset: (id: string) => void;
  onAddDataset: (ds: DatasetRecord) => void;
  onUpdateDataset: (id: string, patch: Partial<DatasetRecord>) => void;
  onDeleteDataset: (id: string) => void;
}

const TIER_FILTERS = ["All", "Hot Stream", "Lakehouse Delta", "Cold Archive"] as const;

export const DataCatalogView: React.FC<DataCatalogViewProps> = ({
  datasets,
  activeDatasetId,
  onSelectDataset,
  onAddDataset,
  onUpdateDataset,
  onDeleteDataset,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<(typeof TIER_FILTERS)[number]>("All");
  const [aiAuditLoading, setAiAuditLoading] = useState<"fast" | "deep" | null>(null);
  const [aiAuditOutput, setAiAuditOutput] = useState<{
    title: string;
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = datasets.filter((d) => {
    const matchesTier = tierFilter === "All" || d.tier === tierFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      d.name.toLowerCase().includes(q) ||
      d.owner.toLowerCase().includes(q) ||
      d.format.toLowerCase().includes(q);
    return matchesTier && matchesSearch;
  });

  const selected = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0];
  const totalStorageTb = datasets.reduce((sum, d) => sum + d.sizeTb, 0);
  const totalPartitions = datasets.reduce((sum, d) => sum + d.partitions, 0);
  const avgQuality =
    datasets.reduce((sum, d) => sum + d.qualityScore, 0) / Math.max(1, datasets.length);

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? "");
        let rows: Array<Record<string, string | number | boolean | null>> = [];
        if (file.name.toLowerCase().endsWith(".json")) {
          const parsed = JSON.parse(text);
          rows = Array.isArray(parsed) ? parsed.slice(0, 400) : [parsed];
        } else {
          rows = parseCsvText(text);
        }

        if (rows.length === 0) {
          setStatusMessage("Uploaded file contained no parseable rows.");
          return;
        }

        const { schema, qualityScore } = profileRows(rows);
        const cleanName = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "_").toLowerCase();
        const newDataset: DatasetRecord = {
          id: `ds-upload-${Date.now()}`,
          name: cleanName || "uploaded_enterprise_dataset",
          tier: "Lakehouse Delta",
          format: "CSV Upload",
          region: "us-east",
          totalRowsFormatted: `${rows.length.toLocaleString()} rows`,
          sizeTb: Number(Math.max(0.01, file.size / (1024 * 1024 * 10)).toFixed(2)),
          partitions: Math.max(4, Math.min(64, Math.ceil(rows.length / 10))),
          ingestionRateEps: 0,
          qualityScore,
          lastCompacted: "Just ingested",
          owner: "Custom Upload",
          description: `User-ingested dataset (${file.name}) automatically profiled across ${schema.length} columns.`,
          schema,
          sampleRows: rows,
        };

        onAddDataset(newDataset);
        onSelectDataset(newDataset.id);
        setStatusMessage(`Ingested "${newDataset.name}" (${rows.length} rows, ${schema.length} columns).`);
      } catch (err) {
        setStatusMessage(
          `Could not parse file: ${err instanceof Error ? err.message : "Invalid CSV/JSON format"}`
        );
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function handleCompactTable() {
    if (!selected) return;
    const compactedSize = Number((selected.sizeTb * 0.94).toFixed(2));
    onUpdateDataset(selected.id, {
      sizeTb: compactedSize,
      lastCompacted: "Just now",
      qualityScore: Math.min(99.9, Number((selected.qualityScore + 0.4).toFixed(1))),
    });
    setStatusMessage(
      `Compacted ${selected.name}: reclaimed ${(selected.sizeTb - compactedSize).toFixed(2)} TB via Z-Order file bin-packing.`
    );
  }

  async function handleRunAiAudit(mode: "fast" | "deep") {
    if (!selected) return;
    setAiAuditLoading(mode);
    setStatusMessage(null);
    try {
      const contextPayload = {
        dataset: selected.name,
        format: selected.format,
        tier: selected.tier,
        sizeTb: selected.sizeTb,
        partitions: selected.partitions,
        ingestionRateEps: selected.ingestionRateEps,
        qualityScore: selected.qualityScore,
        schemaProfile: selected.schema,
        samplePreview: selected.sampleRows.slice(0, 5),
      };

      const res =
        mode === "fast"
          ? await callFastTriage(`Quick data quality and schema lint for ${selected.name}`, contextPayload)
          : await callDeepAnalysis(
              `Conduct a comprehensive Big Data Governance, Partitioning, Z-Order Compaction, and Feature Skewness Audit for ${selected.name}.`,
              contextPayload,
              "high_thinking"
            );

      setAiAuditOutput({
        title:
          mode === "fast"
            ? `Low-Latency Quality Check — ${selected.name}`
            : `High-Thinking Governance & Schema Audit — ${selected.name}`,
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
      });
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Gemini audit failed.");
    } finally {
      setAiAuditLoading(null);
    }
  }

  function handleExportSampleCsv() {
    if (!selected || selected.sampleRows.length === 0) return;
    const headers = selected.schema.map((c) => c.name);
    downloadCsv(`${selected.name}_sample.csv`, headers, selected.sampleRows);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Big Data Lakehouse Catalog & Governance
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {datasets.length} managed tables · {totalStorageTb.toFixed(1)} TB indexed · {totalPartitions.toLocaleString()} partitions · Avg quality {avgQuality.toFixed(1)}%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileUp className="w-3.5 h-3.5" />
            Upload CSV / JSON Dataset
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            onClick={() => setStatusMessage(null)}
            className="underline ml-4 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter datasets by table name, format, or owner..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          />
        </div>

        <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {TIER_FILTERS.map((t) => (
            <button
              key={t}
              onClick={() => setTierFilter(t)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tierFilter === t
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Catalog Table */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-2.5 px-4">Dataset Table</th>
                <th className="py-2.5 px-4">Tier / Format</th>
                <th className="py-2.5 px-4">Region</th>
                <th className="py-2.5 px-4 text-right">Volume</th>
                <th className="py-2.5 px-4 text-right">Size (TB)</th>
                <th className="py-2.5 px-4 text-right">Partitions</th>
                <th className="py-2.5 px-4 text-right">Quality</th>
                <th className="py-2.5 px-4 text-right">Compacted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    No datasets match your current filter. Clear search or upload a CSV/JSON file.
                  </td>
                </tr>
              ) : (
                filtered.map((ds) => {
                  const isActive = ds.id === selected?.id;
                  return (
                    <tr
                      key={ds.id}
                      onClick={() => onSelectDataset(ds.id)}
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? "bg-blue-50/70 dark:bg-blue-950/40"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                          {ds.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ds.owner}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {ds.tier} <span className="text-slate-400 mx-1">·</span> {ds.format}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {ds.region}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {ds.totalRowsFormatted}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {ds.sizeTb.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {ds.partitions}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-emerald-600 dark:text-emerald-400">
                        {ds.qualityScore.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 dark:text-slate-400">
                        {ds.lastCompacted}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Dataset Inspector */}
      {selected && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Database className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>{selected.format}</span>
                <span>·</span>
                <span>{selected.tier}</span>
                <span>·</span>
                <span className="font-mono">{selected.region}</span>
              </div>
              <h2 className="mt-1 text-base font-bold font-mono text-slate-900 dark:text-slate-100">
                {selected.name}
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {selected.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleCompactTable}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Compact & Z-Order
              </button>
              <button
                onClick={handleExportSampleCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                onClick={() => handleRunAiAudit("fast")}
                disabled={aiAuditLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Zap className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                {aiAuditLoading === "fast" ? "Checking..." : "Fast Quality Check"}
              </button>
              <button
                onClick={() => handleRunAiAudit("deep")}
                disabled={aiAuditLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                <Brain className="w-3.5 h-3.5" />
                {aiAuditLoading === "deep" ? "Auditing..." : "Governance Audit"}
              </button>
              {selected.id.startsWith("ds-upload-") && (
                <button
                  onClick={() => onDeleteDataset(selected.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                  title="Remove uploaded dataset"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Schema Statistical Profile Table */}
          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-400" />
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Automated Schema & Distribution Profile ({selected.schema.length} columns)
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                Sample window: {selected.sampleRows.length} records
              </span>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                    <th className="py-2 px-3">Column</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Null Rate</th>
                    <th className="py-2 px-3 text-right">Cardinality</th>
                    <th className="py-2 px-3 text-right">Mean</th>
                    <th className="py-2 px-3 text-right">Std Dev</th>
                    <th className="py-2 px-3 text-right">Min / Max</th>
                    <th className="py-2 px-3 text-right">Skewness</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs font-mono tabular-nums">
                  {selected.schema.map((col) => (
                    <tr key={col.name} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                        {col.name}
                      </td>
                      <td className="py-2 px-3 text-slate-500 dark:text-slate-400">{col.type}</td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                        {col.nullRatePct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                        {col.uniqueCount}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                        {col.mean !== undefined ? col.mean.toLocaleString() : "—"}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                        {col.stdDev !== undefined ? col.stdDev.toLocaleString() : "—"}
                      </td>
                      <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">
                        {col.min !== undefined && col.max !== undefined
                          ? `${col.min} / ${col.max}`
                          : "—"}
                      </td>
                      <td
                        className={`py-2 px-3 text-right ${
                          col.skewness !== undefined && Math.abs(col.skewness) > 1.0
                            ? "text-amber-600 dark:text-amber-400 font-medium"
                            : "text-slate-600 dark:text-slate-400"
                        }`}
                      >
                        {col.skewness !== undefined ? col.skewness.toFixed(2) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Gemini Governance Output */}
      {aiAuditOutput && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {aiAuditOutput.title}
              </h3>
              <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                {aiAuditOutput.model} · {aiAuditOutput.latencyMs} ms
              </p>
            </div>
            <button
              onClick={() => setAiAuditOutput(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>
          <MarkdownView content={aiAuditOutput.text} />
        </div>
      )}
    </div>
  );
};
