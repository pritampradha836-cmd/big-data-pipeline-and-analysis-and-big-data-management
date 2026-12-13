import React, { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Brain,
  Code2,
  Download,
  Play,
  Plus,
  Save,
  Trash2,
  Wand2,
  Zap,
} from "lucide-react";
import type {
  DatasetRecord,
  PythonRunOutput,
  PythonScriptItem,
} from "../types/analytics";
import { callPythonAssist, downloadCsv, runPythonOnServer } from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";

interface PythonWorkbenchViewProps {
  scripts: PythonScriptItem[];
  datasets: DatasetRecord[];
  onSaveScript: (script: PythonScriptItem) => void;
  onCreateScript: (script: PythonScriptItem) => void;
  onDeleteScript: (id: string) => void;
  onLastRunUpdated: (summary: { scriptName: string; durationMs: number; engine: string }) => void;
}

export const PythonWorkbenchView: React.FC<PythonWorkbenchViewProps> = ({
  scripts,
  datasets,
  onSaveScript,
  onCreateScript,
  onDeleteScript,
  onLastRunUpdated,
}) => {
  const [selectedId, setSelectedId] = useState<string>(scripts[0]?.id ?? "");
  const activeScript = scripts.find((s) => s.id === selectedId) ?? scripts[0];

  const [editorCode, setEditorCode] = useState<string>(activeScript?.code ?? "");
  const [scriptName, setScriptName] = useState<string>(activeScript?.name ?? "custom_pipeline.py");
  const [datasetId, setDatasetId] = useState<string>(
    activeScript?.datasetId ?? datasets[0]?.id ?? ""
  );
  const [promptInput, setPromptInput] = useState<string>("");

  const [isRunning, setIsRunning] = useState(false);
  const [runOutput, setRunOutput] = useState<PythonRunOutput | null>(null);

  const [assistLoading, setAssistLoading] = useState<"optimize" | "explain" | "generate" | null>(
    null
  );
  const [assistResult, setAssistResult] = useState<{
    title: string;
    text: string;
    model: string;
    latencyMs: number;
    extractedCode?: string;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedDataset = datasets.find((d) => d.id === datasetId) ?? datasets[0];

  function handleSelectScript(script: PythonScriptItem) {
    setSelectedId(script.id);
    setEditorCode(script.code);
    setScriptName(script.name);
    setDatasetId(script.datasetId);
    setFeedback(null);
  }

  function handleNewScript() {
    const newItem: PythonScriptItem = {
      id: `py-custom-${Date.now()}`,
      name: `workload_${scripts.length + 1}.py`,
      category: "Feature Engineering",
      datasetId: datasets[0]?.id ?? "",
      updatedAt: "Just now",
      code: `# Custom Enterprise Data Science Script
import pandas as pd

print("Profiling dataset distribution and computing summary metrics...")
summary = df.describe()
summary.head(10)
`,
    };
    onCreateScript(newItem);
    handleSelectScript(newItem);
  }

  function handleSaveCurrent() {
    if (!activeScript) return;
    onSaveScript({
      ...activeScript,
      name: scriptName.trim() || "untitled.py",
      datasetId,
      code: editorCode,
      updatedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    });
    setFeedback(`Saved "${scriptName}" to workspace.`);
  }

  async function handleExecute() {
    if (!selectedDataset) return;
    setIsRunning(true);
    setFeedback(null);
    try {
      const result = await runPythonOnServer({
        code: editorCode,
        datasetName: selectedDataset.name,
        rows: selectedDataset.sampleRows,
      });
      setRunOutput(result);
      onLastRunUpdated({
        scriptName,
        durationMs: result.durationMs,
        engine: result.engine,
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Script execution failed.");
    } finally {
      setIsRunning(false);
    }
  }

  async function handleGeminiAssist(action: "optimize" | "explain" | "generate") {
    if (action === "generate" && !promptInput.trim()) {
      setFeedback("Enter a brief workload prompt to generate a Python script.");
      return;
    }
    setAssistLoading(action);
    setFeedback(null);
    try {
      const res = await callPythonAssist({
        action,
        code: editorCode,
        instruction: promptInput,
        datasetSchema: {
          dataset: selectedDataset?.name,
          columns: selectedDataset?.schema.map((c) => ({ name: c.name, type: c.type })),
        },
        mode: action === "explain" ? "low_latency" : "high_thinking",
      });

      const codeMatch = res.text.match(/```(?:python)?\n([\s\S]*?)```/i);
      const extractedCode = codeMatch ? codeMatch[1].trim() : undefined;

      if (action === "generate" && extractedCode) {
        setEditorCode(extractedCode);
        setPromptInput("");
      }

      setAssistResult({
        title:
          action === "optimize"
            ? "Gemini High-Thinking Optimization Review"
            : action === "explain"
              ? "Gemini Fast Explain & Lint"
              : "Generated Enterprise Python Script",
        text: res.text,
        model: res.model,
        latencyMs: res.latencyMs,
        extractedCode,
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Gemini Python assist failed.");
    } finally {
      setAssistLoading(null);
    }
  }

  function handleExportOutputCsv() {
    if (!runOutput || runOutput.tableRows.length === 0) return;
    downloadCsv(
      `${scriptName.replace(/\.py$/, "")}_output.csv`,
      runOutput.tableHeaders,
      runOutput.tableRows
    );
  }

  const lineCount = editorCode.split("\n").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Enterprise Python Script Workbench
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Execute PySpark, Pandas, and Scikit-learn workloads against live lakehouse tables with Gemini code optimization
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleNewScript}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Script
          </button>
          <button
            onClick={handleSaveCurrent}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
          <button
            onClick={handleExecute}
            disabled={isRunning}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {isRunning ? "Running..." : "Run Workload"}
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="underline ml-4 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Saved Script Templates */}
        <div className="xl:col-span-3 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Script Library ({scripts.length})
            </span>
            <Code2 className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {scripts.map((s) => {
              const active = s.id === activeScript?.id;
              return (
                <div
                  key={s.id}
                  onClick={() => handleSelectScript(s)}
                  className={`px-4 py-3 cursor-pointer transition-colors flex items-start justify-between gap-2 ${
                    active
                      ? "bg-blue-50/70 dark:bg-blue-950/40"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                      {s.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {s.category} · {s.updatedAt}
                    </div>
                  </div>
                  {s.id.startsWith("py-custom-") && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteScript(s.id);
                        if (s.id === activeScript?.id) {
                          const nextScript = scripts.find((item) => item.id !== s.id);
                          if (nextScript) {
                            handleSelectScript(nextScript);
                          }
                        }
                      }}
                      className="text-slate-400 hover:text-red-500 p-1 cursor-pointer"
                      title="Delete script"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Center/Right: Editor + AI Prompt Bar */}
        <div className="xl:col-span-9 space-y-4">
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
            {/* Editor Toolbar */}
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/40">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={scriptName}
                  onChange={(e) => setScriptName(e.target.value)}
                  aria-label="Script filename"
                  className="px-2.5 py-1 text-xs font-mono font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 w-56"
                />
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span>Dataset:</span>
                  <select
                    value={datasetId}
                    onChange={(e) => setDatasetId(e.target.value)}
                    className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                  >
                    {datasets.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleGeminiAssist("explain")}
                  disabled={assistLoading !== null}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Zap className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  {assistLoading === "explain" ? "Checking..." : "Fast Lint & Explain"}
                </button>
                <button
                  onClick={() => handleGeminiAssist("optimize")}
                  disabled={assistLoading !== null}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  <Brain className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                  {assistLoading === "optimize" ? "Optimizing..." : "Optimize (High Thinking)"}
                </button>
              </div>
            </div>

            {/* Code Area */}
            <div className="flex bg-slate-950 text-slate-100 font-mono text-xs">
              <div
                aria-hidden="true"
                className="select-none py-4 px-3 text-right text-slate-600 border-r border-slate-800/80 tabular-nums leading-6"
              >
                {Array.from({ length: Math.max(14, lineCount) }, (_, idx) => (
                  <div key={idx}>{idx + 1}</div>
                ))}
              </div>
              <textarea
                value={editorCode}
                onChange={(e) => setEditorCode(e.target.value)}
                spellCheck={false}
                rows={Math.max(14, Math.min(24, lineCount + 1))}
                className="flex-1 p-4 bg-transparent text-slate-100 leading-6 focus:outline-none resize-y"
              />
            </div>

            {/* Natural-Language Python Generator Bar */}
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 ml-1" />
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleGeminiAssist("generate");
                }}
                placeholder="Describe a big data workload to generate in Python (e.g., detect 2-sigma latency anomalies by region)..."
                className="flex-1 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                onClick={() => handleGeminiAssist("generate")}
                disabled={assistLoading !== null}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {assistLoading === "generate" ? "Generating..." : "Generate Code"}
              </button>
            </div>
          </div>

          {/* Gemini Assist Feedback */}
          {assistResult && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {assistResult.title}
                  </h3>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    {assistResult.model} · {assistResult.latencyMs} ms
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {assistResult.extractedCode && (
                    <button
                      onClick={() => {
                        setEditorCode(assistResult.extractedCode!);
                        setFeedback("Applied optimized script to editor.");
                      }}
                      className="px-3 py-1 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                    >
                      Apply Code to Editor
                    </button>
                  )}
                  <button
                    onClick={() => setAssistResult(null)}
                    className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
              <MarkdownView content={assistResult.text} compact />
            </div>
          )}

          {/* Execution Results */}
          {runOutput && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Execution Output
                  </h3>
                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                    Runtime: {runOutput.engine} · Duration: {runOutput.durationMs} ms · Dataset: {selectedDataset?.name}
                  </p>
                </div>
                {runOutput.tableRows.length > 0 && (
                  <button
                    onClick={handleExportOutputCsv}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Table CSV
                  </button>
                )}
              </div>

              {runOutput.error ? (
                <div className="p-5 text-xs font-mono text-red-600 dark:text-red-400">
                  {runOutput.error}
                </div>
              ) : (
                <div className="p-5 space-y-5">
                  {/* Computed Metrics */}
                  {runOutput.metrics.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                      {runOutput.metrics.map((m) => (
                        <div key={m.label} className="p-3">
                          <div className="text-[11px] text-slate-500">{m.label}</div>
                          <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                            {m.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Stdout Console */}
                  <div className="rounded-lg bg-slate-950 text-emerald-300 font-mono text-xs p-3.5 space-y-1 overflow-x-auto">
                    {runOutput.stdout.map((line, i) => (
                      <div key={i} className="whitespace-pre-wrap">
                        {line}
                      </div>
                    ))}
                  </div>

                  {/* Auto-Plotted Result Chart */}
                  {runOutput.chartSeries.length > 0 && (
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={runOutput.chartSeries}
                          margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
                          <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#0f172a",
                              border: "1px solid #1e293b",
                              borderRadius: "8px",
                              fontSize: "12px",
                              color: "#f8fafc",
                            }}
                          />
                          <Bar dataKey="primary" name="Observed / Group Metric" fill="#2563eb" radius={[4, 4, 0, 0]} />
                          {runOutput.chartSeries.some((c) => c.secondary !== undefined) && (
                            <Bar dataKey="secondary" name="Baseline / Predicted" fill="#16a34a" radius={[4, 4, 0, 0]} />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  {/* Result DataFrame Table */}
                  {runOutput.tableRows.length > 0 && (
                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                      <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[11px] text-slate-500">
                            {runOutput.tableHeaders.map((h) => (
                              <th key={h} className="py-2 px-3 font-medium">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {runOutput.tableRows.map((row, idx) => (
                            <tr key={idx}>
                              {runOutput.tableHeaders.map((h) => (
                                <td
                                  key={h}
                                  className={`py-2 px-3 ${
                                    row[h] === "ANOMALY"
                                      ? "text-red-600 dark:text-red-400 font-semibold"
                                      : "text-slate-700 dark:text-slate-300"
                                  }`}
                                >
                                  {String(row[h] ?? "")}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
