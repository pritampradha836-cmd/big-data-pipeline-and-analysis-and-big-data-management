import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import {
  formatGeminiError,
  runGeminiChatTurn,
  runGeminiTask,
  type ChatHistoryItem,
  type GeminiMode,
} from "./server/gemini.ts";
import { executePythonScript, type DataRow } from "./server/pythonRunner.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

function parseMode(raw: unknown, fallback: GeminiMode = "balanced"): GeminiMode {
  if (raw === "high_thinking" || raw === "balanced" || raw === "low_latency") {
    return raw;
  }
  return fallback;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "4mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      models: {
        high_thinking: "gemini-4-hydrogen (ThinkingLevel.HIGH)",
        balanced: "gemini-4-hydrogen (ThinkingLevel.MEDIUM)",
        low_latency: "gemini-3.5-flash-lite",
      },
    });
  });

  // 1. Low-latency stream triage & quick diagnostics (gemini-3.5-flash-lite)
  app.post("/api/gemini/fast-triage", async (req, res) => {
    try {
      const { subject, telemetry } = req.body as {
        subject?: string;
        telemetry?: unknown;
      };
      if (!subject || typeof subject !== "string") {
        res.status(400).json({ error: "Missing subject for triage." });
        return;
      }

      const result = await runGeminiTask({
        mode: "low_latency",
        systemInstruction:
          "You are a principal SRE and Big Data streaming engineer. Deliver ultra-concise, actionable triage in plain prose and short bullet points (under 140 words): 1) Immediate cause, 2) Risk level, 3) Exact remediation command or config parameter.",
        prompt: `Triage target: ${subject}\nLive Telemetry Snapshot:\n${JSON.stringify(telemetry ?? {}, null, 2)}`,
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 2. High-thinking deep analysis (gemini-4-hydrogen + ThinkingLevel.HIGH)
  app.post("/api/gemini/deep-analysis", async (req, res) => {
    try {
      const { topic, context, mode } = req.body as {
        topic?: string;
        context?: unknown;
        mode?: GeminiMode;
      };
      if (!topic || typeof topic !== "string") {
        res.status(400).json({ error: "Missing analysis topic." });
        return;
      }

      const selectedMode = parseMode(mode, "high_thinking");
      const result = await runGeminiTask({
        mode: selectedMode,
        systemInstruction:
          "You are a Distinguished Staff Data Scientist and Distributed Systems Architect at StrataFlux. Perform rigorous root-cause reasoning, statistical evaluation, and big-data optimization grounded strictly in the provided telemetry, schemas, and model metrics. Structure your answer with clear Markdown headings (##), quantitative references, and concrete engineering recommendations.",
        prompt: `Analysis Objective: ${topic}\n\nProvided Enterprise Data & Telemetry Context:\n${JSON.stringify(context ?? {}, null, 2)}`,
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 3. Executive report synthesis (high_thinking or low_latency)
  app.post("/api/gemini/report", async (req, res) => {
    try {
      const { reportType, mode, snapshot, customFocus } = req.body as {
        reportType?: string;
        mode?: GeminiMode;
        snapshot?: unknown;
        customFocus?: string;
      };

      const selectedMode = parseMode(mode, "high_thinking");
      const result = await runGeminiTask({
        mode: selectedMode,
        systemInstruction:
          "You are an Enterprise Chief Data Officer generating an executive-ready big data and data science report. Write cleanly in structured Markdown with sections: ## Executive Summary, ## Throughput & Streaming SLA Assessment, ## Data Governance & Lakehouse Health, ## Predictive Model & Drift Diagnostics, and ## Prioritized Action Roadmap (Next 30 Days). Cite exact metrics from the provided JSON snapshot. Avoid fluff or generic boilerplate.",
        prompt: `Report Type: ${reportType || "Full Enterprise Executive Brief"}\nAdditional Focus: ${customFocus || "Comprehensive platform review"}\n\nLive Platform Snapshot:\n${JSON.stringify(snapshot ?? {}, null, 2)}`,
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 4. Python script generation / optimization / explanation
  app.post("/api/gemini/python-assist", async (req, res) => {
    try {
      const { action, code, instruction, datasetSchema, mode } = req.body as {
        action?: "optimize" | "explain" | "generate";
        code?: string;
        instruction?: string;
        datasetSchema?: unknown;
        mode?: GeminiMode;
      };

      const selectedMode =
        mode ? parseMode(mode) : action === "explain" ? "low_latency" : "high_thinking";

      const actionPrompt =
        action === "generate"
          ? `Write a clean, production-grade Python data-science script for this request: "${instruction || "Compute partition skew and z-score anomalies"}". Output ONLY a concise explanation followed by a single \`\`\`python code block.`
          : action === "optimize"
            ? `Optimize the following enterprise Python/PySpark/Pandas script for millions of events per second (partition pruning, vectorization, memory safety, numerical stability). Provide brief optimization notes and then the complete improved \`\`\`python code block.\n\nCurrent Script:\n\`\`\`python\n${code || ""}\n\`\`\``
            : `Review and explain this Python script concisely: identify logic, computational complexity, potential data-skew or null bugs, and quick fixes.\n\nScript:\n\`\`\`python\n${code || ""}\n\`\`\``;

      const result = await runGeminiTask({
        mode: selectedMode,
        systemInstruction:
          "You are a Principal Data Engineer specializing in PySpark, Pandas, Polars, and Scikit-learn for high-throughput enterprise workloads. Be precise, idiomatic, and practical.",
        prompt: `${actionPrompt}\n\nTarget Dataset Schema:\n${JSON.stringify(datasetSchema ?? {}, null, 2)}`,
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 5. Multi-turn Gemini Data Science Chatbot
  app.post("/api/gemini/chat", async (req, res) => {
    try {
      const { mode, history, message, liveContext } = req.body as {
        mode?: GeminiMode;
        history?: ChatHistoryItem[];
        message?: string;
        liveContext?: unknown;
      };

      if (!message || typeof message !== "string" || !message.trim()) {
        res.status(400).json({ error: "Message cannot be empty." });
        return;
      }

      const selectedMode = parseMode(mode, "balanced");
      const contextBlock = liveContext
        ? `\n\nActive StrataFlux Platform Telemetry Context (use exact figures when relevant):\n${JSON.stringify(liveContext, null, 2)}`
        : "";

      const result = await runGeminiChatTurn({
        mode: selectedMode,
        systemInstruction:
          "You are StrataFlux AI, a specialized Enterprise Big Data Architect and Principal Data Scientist embedded inside the StrataFlux analytics platform. Help the user analyze real-time multi-million-event streams, inspect dataset governance, tune predictive models, debug Python/PySpark scripts, and draft executive recommendations. Be direct, rigorous, quantitative, and use clean Markdown." +
          contextBlock,
        history: Array.isArray(history) ? history.slice(-20) : [],
        message: message.trim().slice(0, 4000),
      });

      res.json(result);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // 6. Execute custom Python enterprise script against active dataset
  app.post("/api/python/execute", async (req, res) => {
    try {
      const { code, datasetName, rows } = req.body as {
        code?: string;
        datasetName?: string;
        rows?: DataRow[];
      };

      const result = await executePythonScript({
        code: typeof code === "string" ? code.slice(0, 20000) : "",
        datasetName: typeof datasetName === "string" ? datasetName.slice(0, 120) : "dataset",
        rows: Array.isArray(rows) ? rows.slice(0, 400) : [],
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to execute Python script.",
      });
    }
  });

  // Graceful error handler for malformed JSON bodies or unexpected route errors
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof SyntaxError && "status" in err) {
        res.status(400).json({ error: "Malformed JSON request payload." });
        return;
      }
      if (err) {
        res.status(500).json({ error: "Internal server error." });
        return;
      }
      next();
    }
  );

  // Frontend serving: Vite middleware in dev, static dist in production
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`StrataFlux server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start StrataFlux server:", err);
  process.exit(1);
});
