import type {
  ClusterNodeTelemetry,
  DatasetRecord,
  PythonScriptItem,
  SavedReport,
  StreamAnomaly,
  StreamDataPoint,
} from "../types/analytics";
import { profileRows, type GenericRow } from "./dataScienceMath";

function buildTelemetryRows(): GenericRow[] {
  const regions = ["us-east", "eu-central", "ap-south", "us-west"];
  const rows: GenericRow[] = [];
  for (let i = 0; i < 48; i++) {
    const region = regions[i % regions.length];
    const baseEps = region === "us-east" ? 1.42 : region === "eu-central" ? 1.05 : region === "ap-south" ? 0.92 : 0.78;
    const wave = Math.sin(i * 0.45) * 0.18 + Math.cos(i * 0.21) * 0.09;
    const spike = i === 17 || i === 36 ? 0.62 : 0;
    const throughput_meps = Number((baseEps + wave + spike).toFixed(3));
    const latency_ms = Number((11.4 + throughput_meps * 6.8 + (spike > 0 ? 19.5 : 0) + (i % 5) * 0.4).toFixed(2));
    const cpu_pct = Number(Math.min(97, 36 + throughput_meps * 28 + (spike > 0 ? 18 : 0)).toFixed(1));
    const partition_lag = Math.round(120 + throughput_meps * 340 + (spike > 0 ? 4800 : (i % 7) * 45));
    const error_rate_ppm = Number((4.2 + latency_ms * 0.35 + (spike > 0 ? 38 : 0)).toFixed(2));
    const payload_kb = Number((1.85 + (i % 6) * 0.32 + (region === "eu-central" ? 0.45 : 0)).toFixed(2));

    rows.push({
      batch_id: `B-${1001 + i}`,
      region,
      throughput_meps,
      latency_ms,
      cpu_pct,
      partition_lag,
      error_rate_ppm,
      payload_kb,
    });
  }
  return rows;
}

function buildFraudRows(): GenericRow[] {
  const channels = ["Card-Present", "API-Checkout", "Instant-Wire", "Mobile-Wallet"];
  const rows: GenericRow[] = [];
  for (let i = 0; i < 44; i++) {
    const channel = channels[i % channels.length];
    const isOutlier = i === 9 || i === 26 || i === 39;
    const amount_usd = Number((isOutlier ? 8400 + i * 95 : 42 + (i % 9) * 115 + Math.sin(i) * 38).toFixed(2));
    const velocity_1h = isOutlier ? 19 + (i % 5) : 1 + (i % 6);
    const geo_distance_km = Number((isOutlier ? 3200 + i * 24 : 8 + (i % 11) * 14).toFixed(1));
    const device_entropy = Number((isOutlier ? 0.91 : 0.14 + (i % 7) * 0.06).toFixed(3));
    const risk_score = Number(
      Math.min(0.99, 0.08 + device_entropy * 0.62 + (velocity_1h / 25) * 0.3 + (amount_usd / 15000) * 0.2).toFixed(3)
    );
    const response_ms = Number((6.4 + velocity_1h * 0.72 + (isOutlier ? 11.2 : 0)).toFixed(2));

    rows.push({
      txn_ref: `TX-${80400 + i}`,
      channel,
      amount_usd,
      velocity_1h,
      geo_distance_km,
      device_entropy,
      risk_score,
      response_ms,
    });
  }
  return rows;
}

function buildSensorLakeRows(): GenericRow[] {
  const plants = ["Austin-Fab-1", "Dresden-Fab-2", "Osaka-Fab-4", "Zurich-Lab-3"];
  const rows: GenericRow[] = [];
  for (let i = 0; i < 40; i++) {
    const facility = plants[i % plants.length];
    const thermal_c = Number((54.5 + Math.sin(i * 0.35) * 6.2 + (i === 28 ? 17.8 : 0)).toFixed(2));
    const vibration_mm = Number((0.42 + (thermal_c - 50) * 0.045 + (i % 4) * 0.05).toFixed(3));
    const power_kw = Number((215 + thermal_c * 2.1 + (i % 5) * 6.4).toFixed(1));
    const yield_pct = Number(Math.max(82, 99.4 - vibration_mm * 5.6 - (i === 28 ? 6.4 : 0)).toFixed(2));
    const throughput_units = Math.round(1180 + yield_pct * 4.5 - vibration_mm * 120);

    rows.push({
      sensor_window: `W-${400 + i}`,
      facility,
      thermal_c,
      vibration_mm,
      power_kw,
      yield_pct,
      throughput_units,
    });
  }
  return rows;
}

export function createInitialDatasets(): DatasetRecord[] {
  const telemetryRows = buildTelemetryRows();
  const telemetryProf = profileRows(telemetryRows);

  const fraudRows = buildFraudRows();
  const fraudProf = profileRows(fraudRows);

  const sensorRows = buildSensorLakeRows();
  const sensorProf = profileRows(sensorRows);

  return [
    {
      id: "ds-clickstream-core",
      name: "global_event_telemetry_v4",
      tier: "Hot Stream",
      format: "Kafka Avro",
      region: "us-east",
      totalRowsFormatted: "148.6B rows",
      sizeTb: 412.8,
      partitions: 1024,
      ingestionRateEps: 2480000,
      qualityScore: telemetryProf.qualityScore,
      lastCompacted: "12 mins ago",
      owner: "Core Streaming Platform",
      description:
        "Multi-region edge clickstream, API gateway latency, and partition lag metrics ingested via 1,024 Kafka partitions.",
      schema: telemetryProf.schema,
      sampleRows: telemetryRows,
    },
    {
      id: "ds-fraud-ledger",
      name: "realtime_payments_risk_iceberg",
      tier: "Lakehouse Delta",
      format: "Apache Iceberg",
      region: "eu-central",
      totalRowsFormatted: "32.4B rows",
      sizeTb: 186.4,
      partitions: 512,
      ingestionRateEps: 940000,
      qualityScore: fraudProf.qualityScore,
      lastCompacted: "41 mins ago",
      owner: "Risk & Fraud Science",
      description:
        "Real-time payment scoring feature table with device entropy, geo-velocity vectors, and calibrated fraud scores.",
      schema: fraudProf.schema,
      sampleRows: fraudRows,
    },
    {
      id: "ds-industrial-iot",
      name: "fab_telemetry_predictive_delta",
      tier: "Lakehouse Delta",
      format: "Delta Parquet",
      region: "ap-south",
      totalRowsFormatted: "64.1B rows",
      sizeTb: 294.2,
      partitions: 768,
      ingestionRateEps: 710000,
      qualityScore: sensorProf.qualityScore,
      lastCompacted: "1 hour ago",
      owner: "Industrial ML Ops",
      description:
        "High-frequency thermal, vibration, and wafer yield telemetry streams feeding predictive maintenance models.",
      schema: sensorProf.schema,
      sampleRows: sensorRows,
    },
  ];
}

export function createInitialClusterNodes(): ClusterNodeTelemetry[] {
  return [
    {
      id: "node-ing-01",
      name: "Ingress-US-East-01",
      role: "Ingestion Gateway",
      region: "us-east",
      throughputEps: 920000,
      cpuPct: 68.4,
      memoryPct: 62.1,
      latencyMs: 9.8,
      partitionLag: 420,
      status: "Nominal",
    },
    {
      id: "node-ing-02",
      name: "Ingress-EU-Cent-02",
      role: "Ingestion Gateway",
      region: "eu-central",
      throughputEps: 760000,
      cpuPct: 61.2,
      memoryPct: 58.7,
      latencyMs: 11.4,
      partitionLag: 310,
      status: "Nominal",
    },
    {
      id: "node-proc-03",
      name: "Flink-Stream-US-03",
      role: "Stream Processor",
      region: "us-east",
      throughputEps: 840000,
      cpuPct: 79.5,
      memoryPct: 74.2,
      latencyMs: 14.2,
      partitionLag: 1180,
      status: "Elevated",
    },
    {
      id: "node-proc-04",
      name: "Flink-Stream-AP-04",
      role: "Stream Processor",
      region: "ap-south",
      throughputEps: 680000,
      cpuPct: 64.0,
      memoryPct: 66.5,
      latencyMs: 12.6,
      partitionLag: 540,
      status: "Nominal",
    },
    {
      id: "node-lake-05",
      name: "Iceberg-Compactor-05",
      role: "Delta Lakehouse",
      region: "eu-central",
      throughputEps: 540000,
      cpuPct: 56.8,
      memoryPct: 71.9,
      latencyMs: 15.9,
      partitionLag: 290,
      status: "Nominal",
    },
    {
      id: "node-lake-06",
      name: "Delta-Writer-USW-06",
      role: "Delta Lakehouse",
      region: "us-west",
      throughputEps: 495000,
      cpuPct: 52.3,
      memoryPct: 60.4,
      latencyMs: 13.1,
      partitionLag: 215,
      status: "Nominal",
    },
    {
      id: "node-ml-07",
      name: "Inference-Tensor-07",
      role: "ML Inference",
      region: "us-east",
      throughputEps: 610000,
      cpuPct: 73.1,
      memoryPct: 81.4,
      latencyMs: 16.5,
      partitionLag: 690,
      status: "Nominal",
    },
    {
      id: "node-ml-08",
      name: "Drift-Scorer-AP-08",
      role: "ML Inference",
      region: "ap-south",
      throughputEps: 445000,
      cpuPct: 58.6,
      memoryPct: 63.2,
      latencyMs: 11.9,
      partitionLag: 185,
      status: "Nominal",
    },
  ];
}

export function createInitialStreamHistory(baseLoadMillions = 2.6): StreamDataPoint[] {
  const now = Date.now();
  const points: StreamDataPoint[] = [];
  for (let i = 23; i >= 0; i--) {
    const t = new Date(now - i * 2000);
    const wave = Math.sin(i * 0.42) * 0.24 + Math.cos(i * 0.19) * 0.11;
    const eps = Math.max(0.4, baseLoadMillions + wave);
    const processed = eps * (0.986 - (i % 4) * 0.003);
    const latency = 11.5 + eps * 3.1 + Math.abs(Math.sin(i)) * 1.9;
    points.push({
      timestamp: t.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      timeMs: t.getTime(),
      eventsPerSec: Number(eps.toFixed(2)),
      processedPerSec: Number(processed.toFixed(2)),
      p99LatencyMs: Number(latency.toFixed(1)),
      anomalyScore: Number((0.12 + Math.abs(Math.sin(i * 0.7)) * 0.22).toFixed(2)),
      backpressurePct: Number((8 + eps * 4.2).toFixed(1)),
      regionThroughput: {
        "us-east": Number((eps * 0.36).toFixed(2)),
        "eu-central": Number((eps * 0.27).toFixed(2)),
        "ap-south": Number((eps * 0.21).toFixed(2)),
        "us-west": Number((eps * 0.16).toFixed(2)),
      },
      regionConsumerLag: {
        "us-east": Math.round(920 + eps * 260 + Math.sin(i * 0.55) * 180 + (i === 5 ? 640 : 0)),
        "eu-central": Math.round(640 + eps * 195 + Math.cos(i * 0.42) * 145),
        "ap-south": Math.round(480 + eps * 150 + Math.sin(i * 0.68 + 1) * 110),
        "us-west": Math.round(310 + eps * 115 + Math.cos(i * 0.5 + 2) * 85),
      },
    });
  }
  return points;
}

export function createInitialAnomalies(): StreamAnomaly[] {
  return [
    {
      id: "ANM-9041",
      timestamp: new Date(Date.now() - 48000).toLocaleTimeString([], { hour12: false }),
      region: "us-east",
      partition: "kafka-p0412",
      metric: "P99 Pipeline Latency",
      observed: 44.8,
      expected: 18.2,
      zScore: 3.42,
      severity: "Critical",
      status: "Open",
    },
    {
      id: "ANM-9040",
      timestamp: new Date(Date.now() - 165000).toLocaleTimeString([], { hour12: false }),
      region: "eu-central",
      partition: "iceberg-c019",
      metric: "Partition Consumer Lag",
      observed: 5120,
      expected: 680,
      zScore: 2.74,
      severity: "Warning",
      status: "Open",
    },
    {
      id: "ANM-9039",
      timestamp: new Date(Date.now() - 310000).toLocaleTimeString([], { hour12: false }),
      region: "ap-south",
      partition: "flink-w0088",
      metric: "Error Rate (PPM)",
      observed: 61.4,
      expected: 12.5,
      zScore: 2.38,
      severity: "Warning",
      status: "Triaged",
    },
  ];
}

export function createInitialPythonScripts(): PythonScriptItem[] {
  return [
    {
      id: "py-zscore-anomaly",
      name: "streaming_zscore_anomaly_detector.py",
      category: "Anomaly Detection",
      datasetId: "ds-clickstream-core",
      updatedAt: "Today, 09:42",
      code: `# StrataFlux Enterprise Streaming Z-Score Anomaly Detector
import pandas as pd
import numpy as np

z_threshold = 1.75
print("Running vectorized rolling Z-score scan on latency_ms...")

mean_val = df["latency_ms"].mean()
std_val = df["latency_ms"].std()

df["z_score"] = (df["latency_ms"] - mean_val) / std_val
anomalies = df[df["z_score"].abs() >= z_threshold]

print("Completed partition anomaly filter. Exporting flagged batches.")
anomalies.head(12)
`,
    },
    {
      id: "py-partition-skew",
      name: "pyspark_partition_skew_audit.py",
      category: "Streaming",
      datasetId: "ds-clickstream-core",
      updatedAt: "Today, 08:15",
      code: `# Distributed PySpark Partition Skew & Regional Throughput Audit
from pyspark.sql import functions as F

print("Aggregating regional event throughput and partition lag...")

skew_report = (
    df.groupby("region")
      .agg(
          avg_throughput=("throughput_meps", "mean"),
          avg_latency=("latency_ms", "mean"),
      )
)

print("Partition skew profile complete.")
skew_report.head(10)
`,
    },
    {
      id: "py-ols-latency",
      name: "predictive_latency_regression.py",
      category: "Feature Engineering",
      datasetId: "ds-clickstream-core",
      updatedAt: "Yesterday",
      code: `# Predictive Latency Scaling Model (OLS Linear Regression)
from sklearn.linear_model import LinearRegression

print("Fitting latency_ms against throughput_meps for capacity planning...")

X = df[["throughput_meps"]]
y = df["latency_ms"]

model = LinearRegression().fit(X, y)
preds = model.predict(X)

print("Model fit converged. Reviewing residual profile.")
df.head(14)
`,
    },
    {
      id: "py-fraud-risk",
      name: "payments_fraud_risk_outlier_scan.py",
      category: "Anomaly Detection",
      datasetId: "ds-fraud-ledger",
      updatedAt: "Yesterday",
      code: `# Real-Time Payment Fraud Outlier Isolation Pipeline
import pandas as pd

z_threshold = 1.65
print("Scanning realtime_payments_risk_iceberg for high-risk outliers...")

high_risk = df[df["risk_score"] > 0.65]
print("Flagged high-entropy payment anomalies for review.")
high_risk.head(10)
`,
    },
  ];
}

export function createInitialReports(): SavedReport[] {
  return [
    {
      id: "rep-baseline-exec",
      title: "Enterprise Platform Health & Capacity Brief — Baseline",
      reportType: "Full Enterprise Executive Brief",
      createdAt: "Baseline Snapshot",
      model: "gemini-4-hydrogen",
      mode: "high_thinking",
      latencyMs: 1420,
      metricsSnapshot: {
        eventsPerSec: 2.64,
        p99LatencyMs: 19.6,
        totalStorageTb: 893.4,
        activeAnomalies: 3,
        modelR2: 0.9312,
      },
      markdown: `## Executive Summary

StrataFlux currently ingests **2.64M events/sec** across four global cloud regions (**US East**, **EU Central**, **AP South**, and **US West**) backed by **2,304 Kafka partitions** and **893.4 TB** of compacted Apache Iceberg and Delta Parquet storage. Overall pipeline health remains within SLA (**19.6 ms P99 latency** vs. 25.0 ms ceiling), with localized partition leader skew identified on \`Flink-Stream-US-03\`.

## Throughput & Streaming SLA Assessment

| Region | Active Brokers | Throughput Share | Avg Consumer Lag | SLA Status |
| :--- | :--- | :--- | :--- | :--- |
| US East | kafka-use1 | 36.0% (0.95M/s) | 1,620 msgs | Watch (Peak Skew) |
| EU Central | kafka-euc1 | 27.0% (0.71M/s) | 1,140 msgs | Nominal |
| AP South | kafka-aps1 | 21.0% (0.55M/s) | 890 msgs | Nominal |
| US West | kafka-usw2 | 16.0% (0.42M/s) | 610 msgs | Nominal |

- **Burst Resilience**: Sustained spikes above **3.0M events/sec** elevate backpressure above 22% on \`us-east\` ingestion gateways; enabling preferred-leader rebalancing reduces worst-case shard lag by ~40%.

## Data Governance & Lakehouse Health

- **Schema Quality**: Mean data quality across managed lakehouse tables stands at **99.7%**, with zero null-rate violations on primary telemetry keys.
- **Compaction Efficiency**: Running Z-Order bin-packing on \`global_event_telemetry_v4\` (412.8 TB) reclaims ~6% small-file overhead and lowers scan latency for downstream predictive training jobs.

## Predictive Model & Drift Diagnostics

- **Holt-Winters Forecasting**: Achieving **R² = 0.9312** and **RMSE = 0.142** over the 36-hour capacity horizon.
- **Concept Drift (PSI)**: Population Stability Index reads **0.064** (*Stable* — well below the 0.10 monitor threshold), confirming current seasonal weights remain well-calibrated.

## Prioritized Action Roadmap (Next 30 Days)

1. **Execute Kafka Preferred Leader Election** on \`clickstream.events\` shards \`S01–S12\` to eliminate hot-key concentration on \`Flink-Stream-US-03\`.
2. **Automate Nightly Iceberg Compaction** across \`realtime_payments_risk_iceberg\` (186.4 TB) to maintain sub-15 ms fraud scoring lookups.
3. **Schedule Continuous PSI Retraining Gate** whenever rolling 7-day PSI crosses **0.20** across regional ingress cohorts.`,
    },
  ];
}

