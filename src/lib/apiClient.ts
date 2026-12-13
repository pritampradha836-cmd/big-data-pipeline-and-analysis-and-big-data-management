import type { GeminiMode, PythonRunOutput } from "../types/analytics";

export interface GeminiApiResponse {
  text: string;
  model: string;
  mode: GeminiMode;
  latencyMs: number;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data as T;
}

export function callFastTriage(subject: string, telemetry: unknown) {
  return postJson<GeminiApiResponse>("/api/gemini/fast-triage", { subject, telemetry });
}

export function callDeepAnalysis(topic: string, context: unknown, mode: GeminiMode = "high_thinking") {
  return postJson<GeminiApiResponse>("/api/gemini/deep-analysis", { topic, context, mode });
}

export function callGenerateReport(params: {
  reportType: string;
  mode: GeminiMode;
  snapshot: unknown;
  customFocus?: string;
}) {
  return postJson<GeminiApiResponse>("/api/gemini/report", params);
}

export function callPythonAssist(params: {
  action: "optimize" | "explain" | "generate";
  code?: string;
  instruction?: string;
  datasetSchema?: unknown;
  mode?: GeminiMode;
}) {
  return postJson<GeminiApiResponse>("/api/gemini/python-assist", params);
}

export function callGeminiChat(params: {
  mode: GeminiMode;
  history: Array<{ role: "user" | "model"; text: string }>;
  message: string;
  liveContext?: unknown;
}) {
  return postJson<GeminiApiResponse>("/api/gemini/chat", params);
}

export function runPythonOnServer(params: {
  code: string;
  datasetName: string;
  rows: Array<Record<string, string | number | boolean | null>>;
}) {
  return postJson<PythonRunOutput>("/api/python/execute", params);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadMarkdown(filename: string, content: string) {
  triggerDownload(new Blob([content], { type: "text/markdown;charset=utf-8" }), filename);
}

export function downloadJson(filename: string, data: unknown) {
  triggerDownload(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" }),
    filename
  );
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Record<string, string | number | boolean | null>>
) {
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.map(escape).join(","),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(",")),
  ];
  triggerDownload(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }), filename);
}
