import React, { useEffect, useRef, useState } from "react";
import { Brain, RotateCcw, Send, X, Zap } from "lucide-react";
import type { ChatMessage, GeminiMode } from "../types/analytics";
import { callGeminiChat } from "../lib/apiClient";
import { MarkdownView } from "./MarkdownView";

interface GeminiChatPanelProps {
  messages: ChatMessage[];
  onAddMessage: (msg: ChatMessage) => void;
  onClearChat: () => void;
  liveContext: Record<string, unknown>;
  isDrawer?: boolean;
  onCloseDrawer?: () => void;
}

const MODE_OPTIONS: Array<{ id: GeminiMode; label: string; hint: string }> = [
  { id: "high_thinking", label: "High Thinking", hint: "gemini-4-hydrogen · ThinkingLevel.HIGH" },
  { id: "balanced", label: "Balanced", hint: "gemini-4-hydrogen · ThinkingLevel.MEDIUM" },
  { id: "low_latency", label: "Low Latency", hint: "gemini-3.5-flash-lite · Fast" },
];

const QUICK_PROMPTS = [
  "Analyze current stream throughput, P99 latency, and open anomalies.",
  "Recommend partitioning & compaction strategy for our largest Iceberg table.",
  "Evaluate our predictive model R², RMSE, and PSI drift status.",
  "Write a PySpark snippet to eliminate hot-key partition skew.",
];

export const GeminiChatPanel: React.FC<GeminiChatPanelProps> = ({
  messages,
  onAddMessage,
  onClearChat,
  liveContext,
  isDrawer = false,
  onCloseDrawer,
}) => {
  const [mode, setMode] = useState<GeminiMode>("balanced");
  const [includeContext, setIncludeContext] = useState(true);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, sending]);

  async function sendPrompt(textOverride?: string) {
    const content = (textOverride ?? input).trim();
    if (!content || sending) return;

    setErrorMsg(null);
    setInput("");

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: "user",
      text: content,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };
    onAddMessage(userMsg);
    setSending(true);

    try {
      const historyPayload = messages.slice(-14).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const res = await callGeminiChat({
        mode,
        history: historyPayload,
        message: content,
        liveContext: includeContext ? liveContext : undefined,
      });

      const modelMsg: ChatMessage = {
        id: `msg-m-${Date.now()}`,
        role: "model",
        text: res.text,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        model: res.model,
        mode: res.mode,
        latencyMs: res.latencyMs,
      };
      onAddMessage(modelMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Gemini chat request failed.");
    } finally {
      setSending(false);
    }
  }

  const activeModeMeta = MODE_OPTIONS.find((m) => m.id === mode)!;

  return (
    <div
      className={`flex flex-col bg-white dark:bg-slate-900 ${
        isDrawer
          ? "h-full border-l border-slate-200 dark:border-slate-800"
          : "h-[640px] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      }`}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            StrataFlux Gemini Data Architect
          </h3>
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {activeModeMeta.hint}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={onClearChat}
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            title="Clear conversation"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          {isDrawer && onCloseDrawer && (
            <button
              onClick={onCloseDrawer}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Close assistant"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Model Selector + Context Toggle */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setMode(opt.id)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === opt.id
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
              }`}
            >
              {opt.id === "high_thinking" && <Brain className="w-3 h-3 text-blue-600 dark:text-blue-400" />}
              {opt.id === "low_latency" && <Zap className="w-3 h-3 text-blue-600 dark:text-blue-400" />}
              {opt.label}
            </button>
          ))}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includeContext}
            onChange={(e) => setIncludeContext(e.target.checked)}
            className="accent-blue-600 rounded"
          />
          Live telemetry context
        </label>
      </div>

      {/* Scrollable Message Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Ask about real-time cluster bottlenecks, predictive model drift, schema partitioning, or enterprise Python pipelines. Responses run on free-tier Gemini models with full conversation history.
            </div>
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Suggested analytical queries
              </div>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  onClick={() => sendPrompt(q)}
                  className="block w-full text-left px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:border-blue-500/50 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                ) : (
                  <MarkdownView content={msg.text} compact />
                )}
              </div>
              <div className="mt-1 px-1 text-[10px] font-mono tabular-nums text-slate-400">
                {msg.timestamp}
                {msg.model && ` · ${msg.model}`}
                {msg.latencyMs !== undefined && ` · ${msg.latencyMs} ms`}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 py-1">
            {mode === "high_thinking"
              ? "Deep reasoning with Gemini 4 Hydrogen (ThinkingLevel.HIGH)..."
              : mode === "low_latency"
                ? "Responding via Gemini 3.5 Flash-Lite..."
                : "Synthesizing response via Gemini 4 Hydrogen..."}
          </div>
        )}

        {errorMsg && (
          <div className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 focus-within:ring-2 focus-within:ring-blue-600/30">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendPrompt();
              }
            }}
            placeholder="Ask StrataFlux Gemini about your data, models, or cluster..."
            className="flex-1 bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            onClick={() => sendPrompt()}
            disabled={sending || !input.trim()}
            className="inline-flex items-center justify-center p-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white transition-colors cursor-pointer"
            aria-label="Send message"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
