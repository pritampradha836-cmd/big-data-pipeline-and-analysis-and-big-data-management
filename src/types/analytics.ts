export type WorkspaceId =
  | "stream"
  | "topology"
  | "catalog"
  | "predictive"
  | "python"
  | "reports";

export type GeminiMode = "high_thinking" | "balanced" | "low_latency";

export type ClusterRegion = "us-east" | "eu-central" | "ap-south" | "us-west";

export interface StreamDataPoint {
  timestamp: string;
  timeMs: number;
  eventsPerSec: number; // in millions or exact count
  processedPerSec: number;
  p99LatencyMs: number;
  anomalyScore: number;
  backpressurePct: number;
  regionThroughput: Record<ClusterRegion, number>;
  regionConsumerLag: Record<ClusterRegion, number>;
}

export interface StreamAnomaly {
  id: string;
  timestamp: string;
  region: ClusterRegion;
  partition: string;
  metric: string;
  observed: number;
  expected: number;
  zScore: number;
  severity: "Warning" | "Critical";
  status: "Open" | "Triaged" | "Resolved";
  aiTriage?: {
    text: string;
    model: string;
    latencyMs: number;
  };
}

export interface ClusterNodeTelemetry {
  id: string;
  name: string;
  role: "Ingestion Gateway" | "Stream Processor" | "Delta Lakehouse" | "ML Inference";
  region: ClusterRegion;
  throughputEps: number;
  cpuPct: number;
  memoryPct: number;
  latencyMs: number;
  partitionLag: number;
  status: "Nominal" | "Elevated" | "Degraded";
}

export interface ColumnProfile {
  name: string;
  type: "number" | "string" | "boolean";
  nullRatePct: number;
  uniqueCount: number;
  mean?: number;
  stdDev?: number;
  min?: number;
  max?: number;
  skewness?: number;
}

export interface DatasetRecord {
  id: string;
  name: string;
  tier: "Hot Stream" | "Lakehouse Delta" | "Cold Archive";
  format: "Apache Iceberg" | "Delta Parquet" | "Kafka Avro" | "CSV Upload";
  region: ClusterRegion;
  totalRowsFormatted: string;
  sizeTb: number;
  partitions: number;
  ingestionRateEps: number;
  qualityScore: number; // computed from actual null rate + outlier bounds
  lastCompacted: string;
  owner: string;
  description: string;
  schema: ColumnProfile[];
  sampleRows: Array<Record<string, string | number | boolean | null>>;
}

export interface PythonScriptItem {
  id: string;
  name: string;
  category: "Streaming" | "Anomaly Detection" | "Feature Engineering" | "Governance";
  datasetId: string;
  updatedAt: string;
  code: string;
}

export interface PythonRunOutput {
  engine: "python3" | "strataflux-dataframe-vm";
  stdout: string[];
  tableHeaders: string[];
  tableRows: Array<Record<string, string | number>>;
  chartSeries: Array<{ label: string; primary: number; secondary?: number }>;
  metrics: Array<{ label: string; value: string }>;
  durationMs: number;
  error?: string;
}

export interface PredictiveModelSummary {
  algorithm: "holt_winters" | "ridge_poly" | "gradient_boost" | "isolation_forest";
  targetMetric: string;
  horizonHours: number;
  confidencePct: number;
  rmse: number;
  mae: number;
  r2: number;
  psiDrift: number;
  driftStatus: "Stable" | "Monitor" | "Retrain Needed";
  trainedAt: string;
}

export interface SavedReport {
  id: string;
  title: string;
  reportType: string;
  createdAt: string;
  model: string;
  mode: GeminiMode;
  latencyMs: number;
  markdown: string;
  metricsSnapshot: {
    eventsPerSec: number;
    p99LatencyMs: number;
    totalStorageTb: number;
    activeAnomalies: number;
    modelR2: number;
  };
}

export interface ChatMessage {
  id: string;
  role: "user" | "model";
  text: string;
  timestamp: string;
  model?: string;
  mode?: GeminiMode;
  latencyMs?: number;
}
