import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { Brain } from "lucide-react";
import type {
  DatasetRecord,
  PredictiveModelSummary,
  StreamDataPoint,
} from "../types/analytics";
import {
  computeCorrelationMatrix,
  runAbHypothesisTest,
  runKMeans,
  runPredictiveModel,
} from "../lib/dataScienceMath";
import { callDeepAnalysis } from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";

interface PredictiveLabViewProps {
  datasets: DatasetRecord[];
  activeDatasetId: string;
  onSelectDataset: (id: string) => void;
  streamHistory: StreamDataPoint[];
  onModelUpdated: (summary: PredictiveModelSummary) => void;
}

type LabTab = "forecast" | "correlation" | "clustering" | "abtest";

const CLUSTER_COLORS = ["#2563eb", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];

export const PredictiveLabView: React.FC<PredictiveLabViewProps> = ({
  datasets,
  activeDatasetId,
  onSelectDataset,
  streamHistory,
  onModelUpdated,
}) => {
  const [activeTab, setActiveTab] = useState<LabTab>("forecast");
  const [algorithm, setAlgorithm] =
    useState<PredictiveModelSummary["algorithm"]>("holt_winters");
  const [targetMetric, setTargetMetric] = useState<string>("eventsPerSec");
  const [horizonHours, setHorizonHours] = useState<number>(36);
  const [confidencePct, setConfidencePct] = useState<number>(95);
  const [regularization, setRegularization] = useState<number>(0.25);
  const [anomalySigma, setAnomalySigma] = useState<number>(2.1);

  // K-Means state
  const [clusterK, setClusterK] = useState<number>(3);
  const [xFeature, setXFeature] = useState<string>("");
  const [yFeature, setYFeature] = useState<string>("");

  // A/B Hypothesis Test state
  const [abParams, setAbParams] = useState({
    controlMean: 18.4,
    controlStd: 4.2,
    controlN: 2400,
    variantMean: 16.9,
    variantStd: 3.9,
    variantN: 2400,
  });

  // Gemini Critique state
  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueOutput, setCritiqueOutput] = useState<{
    text: string;
    model: string;
    latencyMs: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedDataset = datasets.find((d) => d.id === activeDatasetId) ?? datasets[0];
  const numericCols = useMemo(
    () => selectedDataset?.schema.filter((c) => c.type === "number").map((c) => c.name) ?? [],
    [selectedDataset]
  );

  const effectiveX = xFeature && numericCols.includes(xFeature) ? xFeature : numericCols[0] ?? "";
  const effectiveY =
    yFeature && numericCols.includes(yFeature)
      ? yFeature
      : numericCols[1] ?? numericCols[0] ?? "";

  // Historical series for predictive modeling
  const historyValues = useMemo(() => {
    if (targetMetric === "eventsPerSec") {
      return streamHistory.map((p) => p.eventsPerSec);
    }
    if (targetMetric === "p99LatencyMs") {
      return streamHistory.map((p) => p.p99LatencyMs);
    }
    if (selectedDataset && numericCols.includes(targetMetric)) {
      return selectedDataset.sampleRows
        .map((r) => Number(r[targetMetric]))
        .filter(Number.isFinite)
        .slice(0, 32);
    }
    return streamHistory.map((p) => p.eventsPerSec);
  }, [targetMetric, streamHistory, selectedDataset, numericCols]);

  const modelResult = useMemo(
    () =>
      runPredictiveModel({
        algorithm,
        targetMetric,
        historyValues,
        horizonHours,
        confidencePct,
        regularization,
        anomalySigma,
      }),
    [algorithm, targetMetric, historyValues, horizonHours, confidencePct, regularization, anomalySigma]
  );

  useEffect(() => {
    onModelUpdated(modelResult.summary);
  }, [
    modelResult.summary.algorithm,
    modelResult.summary.targetMetric,
    modelResult.summary.r2,
    modelResult.summary.rmse,
    modelResult.summary.psiDrift,
    onModelUpdated,
  ]);

  const correlation = useMemo(
    () => computeCorrelationMatrix(selectedDataset?.sampleRows ?? []),
    [selectedDataset]
  );

  const kmeansResult = useMemo(
    () =>
      effectiveX && effectiveY
        ? runKMeans(selectedDataset?.sampleRows ?? [], effectiveX, effectiveY, clusterK)
        : null,
    [selectedDataset, effectiveX, effectiveY, clusterK]
  );

  const abResult = useMemo(() => runAbHypothesisTest(abParams), [abParams]);

  async function handleGeminiCritique() {
    setErrorMsg(null);
    setCritiqueLoading(true);
    try {
      const payload =
        activeTab === "forecast"
          ? {
              mode: "Predictive Time-Series Model",
              summary: modelResult.summary,
              featureImportance: modelResult.featureImportance,
              residuals: modelResult.residuals,
              hyperparameters: { horizonHours, confidencePct, regularization, anomalySigma },
            }
          : activeTab === "correlation"
            ? {
                mode: "Feature Correlation & Collinearity Matrix",
                dataset: selectedDataset?.name,
                columns: correlation.columns,
                strongPairs: correlation.strongPairs,
              }
            : activeTab === "clustering"
              ? {
                  mode: "K-Means Unsupervised Clustering",
                  dataset: selectedDataset?.name,
                  k: clusterK,
                  axes: { x: effectiveX, y: effectiveY },
                  silhouetteApprox: kmeansResult?.silhouetteApprox,
                  centroids: kmeansResult?.centroids,
                }
              : {
                  mode: "Welch's A/B Statistical Hypothesis Test",
                  inputs: abParams,
                  result: abResult,
                };

      const res = await callDeepAnalysis(
        `Provide a staff data scientist peer review and actionable optimization plan for the active ${activeTab} analysis.`,
        payload,
        "high_thinking"
      );
      setCritiqueOutput({ text: res.text, model: res.model, latencyMs: res.latencyMs });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gemini model critique failed.");
    } finally {
      setCritiqueLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Data Science & Predictive Modeling Lab
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Forecasting, PSI concept drift, Pearson correlation matrices, K-Means clustering, and A/B hypothesis testing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedDataset?.id ?? ""}
            onChange={(e) => onSelectDataset(e.target.value)}
            aria-label="Active dataset"
            className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {datasets.map((ds) => (
              <option key={ds.id} value={ds.id}>
                {ds.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleGeminiCritique}
            disabled={critiqueLoading}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Brain className="w-3.5 h-3.5" />
            {critiqueLoading ? "Analyzing..." : "Deep Science Critique"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Lab Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        {[
          { id: "forecast" as const, label: "Forecasting & Drift (PSI)" },
          { id: "correlation" as const, label: "Correlation Matrix" },
          { id: "clustering" as const, label: "K-Means Clustering" },
          { id: "abtest" as const, label: "A/B Hypothesis Test" },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab.id
                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FORECASTING & CONCEPT DRIFT */}
      {activeTab === "forecast" && (
        <div className="space-y-6">
          {/* Model Controls & Accuracy Strip */}
          <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Model Configuration
              </h2>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Algorithm
                </label>
                <select
                  value={algorithm}
                  onChange={(e) =>
                    setAlgorithm(e.target.value as PredictiveModelSummary["algorithm"])
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="holt_winters">Holt-Winters Seasonal Smoothing</option>
                  <option value="ridge_poly">Ridge Polynomial Regression</option>
                  <option value="gradient_boost">Gradient Boosted Ensemble</option>
                  <option value="isolation_forest">Isolation Forest Anomaly Baseline</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Target Metric
                </label>
                <select
                  value={targetMetric}
                  onChange={(e) => setTargetMetric(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="eventsPerSec">stream.eventsPerSec (M/s)</option>
                  <option value="p99LatencyMs">stream.p99LatencyMs (ms)</option>
                  {numericCols.map((col) => (
                    <option key={col} value={col}>
                      {selectedDataset?.name}.{col}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Forecast Horizon</span>
                  <span className="font-mono tabular-nums font-medium">{horizonHours}h</span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={72}
                  step={6}
                  value={horizonHours}
                  onChange={(e) => setHorizonHours(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Confidence Band</span>
                  <span className="font-mono tabular-nums font-medium">{confidencePct}%</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={99}
                  step={5}
                  value={confidencePct}
                  onChange={(e) => setConfidencePct(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">L2 Regularization (λ)</span>
                  <span className="font-mono tabular-nums font-medium">
                    {regularization.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1.5}
                  step={0.05}
                  value={regularization}
                  onChange={(e) => setRegularization(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-400">Anomaly Threshold</span>
                  <span className="font-mono tabular-nums font-medium">
                    ±{anomalySigma.toFixed(1)}σ
                  </span>
                </div>
                <input
                  type="range"
                  min={1.4}
                  max={3.5}
                  step={0.1}
                  value={anomalySigma}
                  onChange={(e) => setAnomalySigma(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </div>
            </div>

            {/* Forecast Chart + KPIs */}
            <div className="xl:col-span-3 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">R² Goodness of Fit</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {modelResult.summary.r2.toFixed(4)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">RMSE / MAE</div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {modelResult.summary.rmse.toFixed(2)}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      / {modelResult.summary.mae.toFixed(2)}
                    </span>
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Concept Drift (PSI)
                  </div>
                  <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {modelResult.summary.psiDrift.toFixed(3)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400">Drift Verdict</div>
                  <div
                    className={`mt-1 text-base font-bold ${
                      modelResult.summary.driftStatus === "Retrain Needed"
                        ? "text-red-600 dark:text-red-400"
                        : modelResult.summary.driftStatus === "Monitor"
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {modelResult.summary.driftStatus}
                  </div>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Observed vs. Predictive Forecast & {confidencePct}% Confidence Envelope
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Target: <span className="font-mono">{targetMetric}</span> · Shaded upper/lower prediction interval
                    </p>
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={modelResult.series}
                      margin={{ top: 8, right: 16, left: -10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="step" tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748b" }} tickLine={false} axisLine={false} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#0f172a",
                          border: "1px solid #1e293b",
                          borderRadius: "8px",
                          fontSize: "12px",
                          color: "#f8fafc",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="upper"
                        name="Upper Bound"
                        stroke="none"
                        fill="#2563eb"
                        fillOpacity={0.12}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="lower"
                        name="Lower Bound"
                        stroke="none"
                        fill="#ffffff"
                        fillOpacity={0.0}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="actual"
                        name="Observed"
                        stroke="#0ea5e9"
                        strokeWidth={2}
                        dot={{ r: 2.5, fill: "#0ea5e9" }}
                        connectNulls={false}
                        isAnimationActive={false}
                      />
                      <Line
                        type="monotone"
                        dataKey="fitted"
                        name="Model Forecast"
                        stroke="#2563eb"
                        strokeWidth={2.2}
                        strokeDasharray="5 3"
                        dot={false}
                        isAnimationActive={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>

          {/* Feature Importance & Residual Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                SHAP-Style Feature Importance Attribution (%)
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={modelResult.featureImportance}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: "#64748b" }} tickFormatter={(v) => `${v}%`} />
                    <YAxis dataKey="feature" type="category" width={155} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        border: "1px solid #1e293b",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#f8fafc",
                      }}
                    />
                    <Bar dataKey="importancePct" name="Importance %" fill="#2563eb" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                Standardized Residual Error Distribution
              </h3>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={modelResult.residuals} margin={{ top: 4, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis dataKey="bin" tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748b" }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#0f172a",
                        border: "1px solid #1e293b",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#f8fafc",
                      }}
                    />
                    <Bar dataKey="count" name="Samples" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PEARSON CORRELATION MATRIX */}
      {activeTab === "correlation" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="xl:col-span-2 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 overflow-x-auto">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pearson Correlation Matrix (r) — {selectedDataset?.name}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
              Blue denotes positive linear correlation; Crimson denotes inverse correlation
            </p>

            {correlation.columns.length === 0 ? (
              <p className="text-xs text-slate-500 py-8">
                Select a dataset with at least 2 numeric columns to compute correlations.
              </p>
            ) : (
              <table className="w-full border-collapse text-xs font-mono tabular-nums">
                <thead>
                  <tr>
                    <th className="p-2 text-left text-slate-500">Feature</th>
                    {correlation.columns.map((c) => (
                      <th key={c} className="p-2 text-center text-slate-500 font-medium">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {correlation.columns.map((rowCol, i) => (
                    <tr key={rowCol}>
                      <td className="p-2 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {rowCol}
                      </td>
                      {correlation.matrix[i].map((val, j) => {
                        const intensity = Math.abs(val);
                        const bg =
                          i === j
                            ? "rgba(148, 163, 184, 0.18)"
                            : val >= 0
                              ? `rgba(37, 99, 235, ${0.12 + intensity * 0.65})`
                              : `rgba(220, 38, 38, ${0.12 + intensity * 0.65})`;
                        const textClass =
                          intensity > 0.55 && i !== j
                            ? "text-white font-semibold"
                            : "text-slate-900 dark:text-slate-100";
                        return (
                          <td
                            key={`${i}-${j}`}
                            className={`p-2.5 text-center border border-white/60 dark:border-slate-900 ${textClass}`}
                            style={{ backgroundColor: bg }}
                          >
                            {val.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Collinearity & Feature Pairs (|r| ≥ 0.45)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
              Pairs with |r| &gt; 0.80 may require PCA reduction or Ridge regularization
            </p>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {correlation.strongPairs.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No strong linear collinearity detected above |r| = 0.45.
                </p>
              ) : (
                correlation.strongPairs.map((pair) => (
                  <div
                    key={`${pair.colA}-${pair.colB}`}
                    className="py-2.5 flex items-center justify-between text-xs"
                  >
                    <div className="font-mono text-slate-800 dark:text-slate-200">
                      {pair.colA} <span className="text-slate-400">×</span> {pair.colB}
                    </div>
                    <div
                      className={`font-mono tabular-nums font-semibold ${
                        Math.abs(pair.r) >= 0.8
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      r = {pair.r > 0 ? "+" : ""}
                      {pair.r.toFixed(2)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: K-MEANS CLUSTERING */}
      {activeTab === "clustering" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              K-Means Segmentation Controls
            </h2>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                X-Axis Feature
              </label>
              <select
                value={effectiveX}
                onChange={(e) => setXFeature(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {numericCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-600 dark:text-slate-400">
                Y-Axis Feature
              </label>
              <select
                value={effectiveY}
                onChange={(e) => setYFeature(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {numericCols.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">Cluster Count (k)</span>
                <span className="font-mono font-semibold">{clusterK}</span>
              </div>
              <input
                type="range"
                min={2}
                max={6}
                step={1}
                value={clusterK}
                onChange={(e) => setClusterK(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer"
              />
            </div>

            {kmeansResult && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Silhouette Separation</span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {kmeansResult.silhouetteApprox.toFixed(3)}
                  </span>
                </div>
                <div className="space-y-1.5 pt-1">
                  {kmeansResult.centroids.map((c) => (
                    <div
                      key={c.cluster}
                      className="flex items-center justify-between text-xs font-mono tabular-nums"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-xs inline-block"
                          style={{
                            backgroundColor: CLUSTER_COLORS[c.cluster % CLUSTER_COLORS.length],
                          }}
                        />
                        Cluster {c.cluster + 1} ({c.size} pts)
                      </span>
                      <span className="text-slate-500">
                        ({c.x}, {c.y})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="xl:col-span-2 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2D Feature Space Cluster Projection
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-4">
              Iterative Euclidean K-Means convergence on <span className="font-mono">{effectiveX}</span> vs.{" "}
              <span className="font-mono">{effectiveY}</span>
            </p>
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 10, right: 20, bottom: 16, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={effectiveX}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={effectiveY}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                  />
                  <ZAxis range={[55, 55]} />
                  <Tooltip
                    cursor={{ strokeDasharray: "3 3" }}
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      border: "1px solid #1e293b",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#f8fafc",
                    }}
                  />
                  <Scatter data={kmeansResult?.points ?? []} name="Samples">
                    {(kmeansResult?.points ?? []).map((pt, idx) => (
                      <Cell
                        key={idx}
                        fill={CLUSTER_COLORS[pt.cluster % CLUSTER_COLORS.length]}
                      />
                    ))}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: WELCH'S A/B HYPOTHESIS TEST */}
      {activeTab === "abtest" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Experiment Parameters (Welch Two-Sample t-Test)
            </h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Control Pipeline (A)
                </div>
                <label className="block text-xs text-slate-500">
                  Mean
                  <input
                    type="number"
                    step="0.1"
                    value={abParams.controlMean}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, controlMean: Number(e.target.value) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  Std Dev
                  <input
                    type="number"
                    step="0.1"
                    value={abParams.controlStd}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, controlStd: Math.max(0.1, Number(e.target.value)) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  Sample Size (n)
                  <input
                    type="number"
                    step="100"
                    value={abParams.controlN}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, controlN: Math.max(10, Number(e.target.value)) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Variant Pipeline (B)
                </div>
                <label className="block text-xs text-slate-500">
                  Mean
                  <input
                    type="number"
                    step="0.1"
                    value={abParams.variantMean}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, variantMean: Number(e.target.value) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  Std Dev
                  <input
                    type="number"
                    step="0.1"
                    value={abParams.variantStd}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, variantStd: Math.max(0.1, Number(e.target.value)) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
                <label className="block text-xs text-slate-500">
                  Sample Size (n)
                  <input
                    type="number"
                    step="100"
                    value={abParams.variantN}
                    onChange={(e) =>
                      setAbParams((p) => ({ ...p, variantN: Math.max(10, Number(e.target.value)) }))
                    }
                    className="mt-1 w-full px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Inference & Statistical Significance
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-4 font-mono tabular-nums">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-sans text-slate-500">Relative Delta</div>
                  <div className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {abResult.liftPct > 0 ? "+" : ""}
                    {abResult.liftPct.toFixed(2)}%
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-sans text-slate-500">Two-Tailed p-Value</div>
                  <div className="text-xl font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {abResult.pValue.toFixed(4)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-sans text-slate-500">Welch t-Statistic</div>
                  <div className="text-lg font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {abResult.tStat.toFixed(3)}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-sans text-slate-500">Cohen's d Effect Size</div>
                  <div className="text-lg font-bold mt-1 text-slate-900 dark:text-slate-100">
                    {abResult.cohenD.toFixed(3)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 font-mono tabular-nums">
                95% CI: [{abResult.ciLow}, {abResult.ciHigh}]
              </span>
              <span
                className={`font-semibold ${
                  abResult.significant
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {abResult.significant
                  ? "Statistically Significant (α = 0.05)"
                  : "Not Significant (Fail to Reject H₀)"}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Gemini High-Thinking Science Critique */}
      {critiqueOutput && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Gemini High-Thinking Data Science Critique
              </h3>
              <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                {critiqueOutput.model} · ThinkingLevel.HIGH · {critiqueOutput.latencyMs} ms
              </p>
            </div>
            <button
              onClick={() => setCritiqueOutput(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>
          <MarkdownView content={critiqueOutput.text} />
        </div>
      )}
    </div>
  );
};
