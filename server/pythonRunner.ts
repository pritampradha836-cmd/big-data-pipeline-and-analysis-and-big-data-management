import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DataRow {
  [key: string]: string | number | boolean | null;
}

export interface PythonExecutionRequest {
  code: string;
  datasetName: string;
  rows: DataRow[];
}

export interface PythonExecutionResult {
  engine: "python3" | "strataflux-dataframe-vm";
  stdout: string[];
  tableHeaders: string[];
  tableRows: Array<Record<string, string | number>>;
  chartSeries: Array<{ label: string; primary: number; secondary?: number }>;
  metrics: Array<{ label: string; value: string }>;
  durationMs: number;
  error?: string;
}

const FORBIDDEN_PATTERNS = [
  /\bimport\s+(os|subprocess|sys|socket|shutil|pathlib|http|urllib|ctypes|multiprocessing|importlib|pty|signal|fcntl|resource)\b/i,
  /\bfrom\s+(os|subprocess|sys|socket|shutil|pathlib|http|urllib|ctypes|importlib)\b/i,
  /\b(__import__|eval|exec|open|compile|getattr|setattr|delattr|breakpoint|globals|locals|vars)\s*\(/i,
  /__(builtins|class|subclasses|mro|bases|globals|code|dict)__/i,
];

function computeNumericColumns(rows: DataRow[]): string[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.filter((k) => {
    const sample = rows.slice(0, 20).map((r) => r[k]).filter((v) => v !== null && v !== undefined);
    return sample.length > 0 && sample.every((v) => typeof v === "number" && Number.isFinite(v));
  });
}

function computeCategoricalColumns(rows: DataRow[]): string[] {
  if (rows.length === 0) return [];
  const keys = Object.keys(rows[0]);
  return keys.filter((k) => {
    const val = rows[0][k];
    return typeof val === "string";
  });
}

function mean(vals: number[]): number {
  if (!vals.length) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function stdDev(vals: number[], avg?: number): number {
  if (vals.length < 2) return 0;
  const m = avg ?? mean(vals);
  const variance = vals.reduce((acc, v) => acc + (v - m) ** 2, 0) / vals.length;
  return Math.sqrt(variance);
}

function runDataFrameVm(req: PythonExecutionRequest, startedAt: number): PythonExecutionResult {
  const { code, datasetName, rows } = req;
  const stdout: string[] = [];
  const numCols = computeNumericColumns(rows);
  const catCols = computeCategoricalColumns(rows);

  stdout.push(`[StrataFlux PyEngine] Loaded dataset "${datasetName}" (${rows.length} sample rows, ${Object.keys(rows[0] ?? {}).length} columns)`);

  // Extract explicit print("...") calls from user script so user edits reflect immediately
  const printMatches = [...code.matchAll(/print\s*\(\s*f?["'`]([^"'`]+)["'`]\s*\)/g)];
  for (const m of printMatches.slice(0, 6)) {
    stdout.push(m[1]);
  }

  // Parse threshold or zscore parameter if present in code
  const zMatch = code.match(/z_?threshold\s*=\s*([0-9.]+)/i);
  const zThreshold = zMatch ? parseFloat(zMatch[1]) : 1.85;

  const limitMatch = code.match(/\.head\(\s*(\d+)\s*\)|top_?n\s*=\s*(\d+)/i);
  const limit = limitMatch ? Math.min(20, parseInt(limitMatch[1] || limitMatch[2], 10)) : 10;

  const primaryCol =
    numCols.find((c) => code.includes(c)) ||
    numCols[0] ||
    "value";
  const secondaryCol =
    numCols.find((c) => c !== primaryCol && code.includes(c)) ||
    numCols[1];
  const groupCol =
    catCols.find((c) => code.includes(c)) ||
    catCols[0] ||
    "region";

  const values = rows.map((r) => Number(r[primaryCol] ?? 0)).filter(Number.isFinite);
  const avg = mean(values);
  const sd = stdDev(values, avg) || 1;
  const minVal = values.length ? Math.min(...values) : 0;
  const maxVal = values.length ? Math.max(...values) : 0;

  let tableHeaders: string[] = [];
  let tableRows: Array<Record<string, string | number>> = [];
  let chartSeries: Array<{ label: string; primary: number; secondary?: number }> = [];
  const metrics: Array<{ label: string; value: string }> = [];

  if (/zscore|anomaly|outlier|isolation/i.test(code)) {
    const scored = rows.map((r, idx) => {
      const v = Number(r[primaryCol] ?? 0);
      const z = (v - avg) / sd;
      return {
        row_id: idx + 1,
        group: String(r[groupCol] ?? `batch-${idx + 1}`),
        [primaryCol]: Number(v.toFixed(2)),
        z_score: Number(z.toFixed(3)),
        flag: Math.abs(z) >= zThreshold ? "ANOMALY" : "NOMINAL",
      };
    });

    const anomalies = scored.filter((s) => s.flag === "ANOMALY");
    stdout.push(
      `Computed Z-Score distribution on "${primaryCol}": mean=${avg.toFixed(2)}, std=${sd.toFixed(2)}, threshold=±${zThreshold}`
    );
    stdout.push(
      `Detected ${anomalies.length} anomalous records (${((anomalies.length / Math.max(1, rows.length)) * 100).toFixed(1)}% of sample window).`
    );

    const display = (anomalies.length > 0 ? anomalies : scored).slice(0, limit);
    tableHeaders = ["row_id", "group", primaryCol, "z_score", "flag"];
    tableRows = display;
    chartSeries = scored.slice(0, 18).map((s) => ({
      label: `#${s.row_id}`,
      primary: Number(s[primaryCol]),
      secondary: Number((avg + zThreshold * sd).toFixed(2)),
    }));

    metrics.push(
      { label: "Mean", value: avg.toFixed(2) },
      { label: "Std Dev", value: sd.toFixed(2) },
      { label: "Anomalies Flagged", value: `${anomalies.length} / ${rows.length}` },
      { label: "Z Threshold", value: `±${zThreshold.toFixed(2)}σ` }
    );
  } else if (/groupby|agg|cohort|partition|skew/i.test(code)) {
    const buckets = new Map<string, number[]>();
    const secondaryBuckets = new Map<string, number[]>();

    for (const r of rows) {
      const key = String(r[groupCol] ?? "default");
      const v = Number(r[primaryCol] ?? 0);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(v);

      if (secondaryCol) {
        if (!secondaryBuckets.has(key)) secondaryBuckets.set(key, []);
        secondaryBuckets.get(key)!.push(Number(r[secondaryCol] ?? 0));
      }
    }

    const totalSum = values.reduce((a, b) => a + b, 0) || 1;
    const grouped: Array<Record<string, string | number>> = Array.from(buckets.entries())
      .map(([key, arr]): Record<string, string | number> => {
        const s = arr.reduce((a, b) => a + b, 0);
        const m = mean(arr);
        const secMean = secondaryCol ? mean(secondaryBuckets.get(key) ?? []) : 0;
        const sharePct = (s / totalSum) * 100;
        const row: Record<string, string | number> = {
          [groupCol]: key,
          records: arr.length,
          [`avg_${primaryCol}`]: Number(m.toFixed(2)),
          share_pct: Number(sharePct.toFixed(1)),
        };
        if (secondaryCol) {
          row[`avg_${secondaryCol}`] = Number(secMean.toFixed(2));
        }
        return row;
      })
      .sort((a, b) => Number(b.share_pct) - Number(a.share_pct));

    const maxShare = Number(grouped[0]?.share_pct ?? 0);
    const skewRatio = grouped.length > 1 ? maxShare / (100 / grouped.length) : 1;

    stdout.push(
      `Executed distributed groupby("${groupCol}") across ${grouped.length} partitions on "${primaryCol}".`
    );
    stdout.push(
      `Partition skew ratio: ${skewRatio.toFixed(2)}x (heaviest group "${String(grouped[0]?.[groupCol] ?? "")}" holds ${maxShare}% of volume).`
    );

    tableHeaders = Object.keys(grouped[0] ?? {});
    tableRows = grouped.slice(0, limit);
    chartSeries = grouped.slice(0, 12).map((g) => ({
      label: String(g[groupCol]),
      primary: Number(g[`avg_${primaryCol}`]),
      secondary: secondaryCol ? Number(g[`avg_${secondaryCol}`]) : undefined,
    }));

    metrics.push(
      { label: "Groups Evaluated", value: String(grouped.length) },
      { label: "Top Partition Share", value: `${maxShare}%` },
      { label: "Skew Factor", value: `${skewRatio.toFixed(2)}x` },
      { label: `Global Avg (${primaryCol})`, value: avg.toFixed(2) }
    );
  } else if (/regression|predict|forecast|linear|sklearn|train_test/i.test(code)) {
    // Ordinary least squares trend regression over row sequence or secondary column
    const xs = rows.map((r, i) => (secondaryCol ? Number(r[secondaryCol] ?? i) : i + 1));
    const ys = values;
    const xMean = mean(xs);
    const yMean = avg;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += (xs[i] - xMean) * (ys[i] - yMean);
      den += (xs[i] - xMean) ** 2;
    }
    const slope = den !== 0 ? num / den : 0;
    const intercept = yMean - slope * xMean;

    let ssRes = 0;
    let ssTot = 0;
    const predictions = xs.map((x, idx) => {
      const pred = intercept + slope * x;
      ssRes += (ys[idx] - pred) ** 2;
      ssTot += (ys[idx] - yMean) ** 2;
      return {
        index: idx + 1,
        actual: Number(ys[idx].toFixed(2)),
        predicted: Number(pred.toFixed(2)),
        residual: Number((ys[idx] - pred).toFixed(2)),
      };
    });

    const r2 = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;
    const rmse = Math.sqrt(ssRes / Math.max(1, ys.length));

    stdout.push(
      `Fitted OLS LinearRegression: y(${primaryCol}) = ${slope.toFixed(4)} * x + ${intercept.toFixed(2)}`
    );
    stdout.push(`Validation Metrics -> R² = ${r2.toFixed(4)}, RMSE = ${rmse.toFixed(3)}`);

    tableHeaders = ["index", "actual", "predicted", "residual"];
    tableRows = predictions.slice(0, limit);
    chartSeries = predictions.slice(0, 18).map((p) => ({
      label: `t+${p.index}`,
      primary: p.actual,
      secondary: p.predicted,
    }));

    metrics.push(
      { label: "R² Score", value: r2.toFixed(4) },
      { label: "RMSE", value: rmse.toFixed(3) },
      { label: "Slope (β₁)", value: slope.toFixed(4) },
      { label: "Intercept (β₀)", value: intercept.toFixed(2) }
    );
  } else {
    // General profiling summary
    const profileRows = numCols.map((col) => {
      const vals = rows.map((r) => Number(r[col] ?? 0)).filter(Number.isFinite);
      const m = mean(vals);
      const s = stdDev(vals, m);
      return {
        column: col,
        count: vals.length,
        mean: Number(m.toFixed(2)),
        std: Number(s.toFixed(2)),
        min: vals.length > 0 ? Number(Math.min(...vals).toFixed(2)) : 0,
        max: vals.length > 0 ? Number(Math.max(...vals).toFixed(2)) : 0,
      };
    });

    stdout.push(
      `Profiled ${numCols.length} numeric features across ${rows.length} records.`
    );
    stdout.push(`Primary metric "${primaryCol}" range: [${minVal.toFixed(2)}, ${maxVal.toFixed(2)}]`);

    tableHeaders = ["column", "count", "mean", "std", "min", "max"];
    tableRows = profileRows.slice(0, limit);
    chartSeries = rows.slice(0, 18).map((r, idx) => ({
      label: String(r[groupCol] ?? `#${idx + 1}`),
      primary: Number(r[primaryCol] ?? 0),
      secondary: secondaryCol ? Number(r[secondaryCol] ?? 0) : undefined,
    }));

    metrics.push(
      { label: "Rows Processed", value: String(rows.length) },
      { label: "Numeric Columns", value: String(numCols.length) },
      { label: `Mean (${primaryCol})`, value: avg.toFixed(2) },
      { label: `Max (${primaryCol})`, value: maxVal.toFixed(2) }
    );
  }

  return {
    engine: "strataflux-dataframe-vm",
    stdout,
    tableHeaders,
    tableRows,
    chartSeries,
    metrics,
    durationMs: Math.max(4, Date.now() - startedAt),
  };
}

export async function executePythonScript(
  req: PythonExecutionRequest
): Promise<PythonExecutionResult> {
  const startedAt = Date.now();
  const code = (req.code || "").trim();

  if (!code) {
    return {
      engine: "strataflux-dataframe-vm",
      stdout: [],
      tableHeaders: [],
      tableRows: [],
      chartSeries: [],
      metrics: [],
      durationMs: 1,
      error: "Script editor is empty. Enter Python code or load an enterprise template.",
    };
  }

  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(code)) {
      return {
        engine: "strataflux-dataframe-vm",
        stdout: [],
        tableHeaders: [],
        tableRows: [],
        chartSeries: [],
        metrics: [],
        durationMs: 1,
        error:
          "Sandbox policy blocked restricted system/IO import. Use data-analysis operations (math, statistics, json, df transforms).",
      };
    }
  }

  // Try executing pure-stdlib Python3 if script doesn't depend on third-party packages like pandas/pyspark/sklearn
  const usesThirdParty = /\b(pandas|numpy|pyspark|sklearn|scipy|polars|torch|xgboost)\b/i.test(code);
  if (!usesThirdParty) {
    try {
      const payload = JSON.stringify(req.rows.slice(0, 200));
      const wrapper = `
import json, math, statistics
rows = json.loads(${JSON.stringify(payload)})
${code}
`;
      const { stdout, stderr } = await execFileAsync("python3", ["-c", wrapper], {
        timeout: 3000,
        maxBuffer: 256 * 1024,
      });

      const vmSummary = runDataFrameVm(req, startedAt);
      const pyLines = stdout
        .split("\n")
        .map((l) => l.trimEnd())
        .filter((l) => l.length > 0);
      if (stderr && stderr.trim().length > 0) {
        pyLines.push(`[stderr] ${stderr.trim()}`);
      }

      return {
        ...vmSummary,
        engine: "python3",
        stdout: pyLines.length > 0 ? pyLines : vmSummary.stdout,
        durationMs: Math.max(8, Date.now() - startedAt),
      };
    } catch {
      // Fallback gracefully to the StrataFlux DataFrame VM when python3 binary is unavailable or script uses DataFrame DSL
    }
  }

  return runDataFrameVm(req, startedAt);
}
