import { GoogleGenAI, ThinkingLevel } from "@google/genai";

export type GeminiMode = "high_thinking" | "balanced" | "low_latency";

export const MODEL_ROUTING: Record<
  GeminiMode,
  {
    model: string;
    label: string;
    thinkingLevel?: ThinkingLevel;
  }
> = {
  high_thinking: {
    model: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen (High Thinking)",
    thinkingLevel: ThinkingLevel.HIGH,
  },
  balanced: {
    model: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen (Balanced)",
    thinkingLevel: ThinkingLevel.MEDIUM,
  },
  low_latency: {
    model: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite (Low Latency)",
  },
};

function createClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new Error(
      "GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === "object" && err !== null && "status" in err
          ? Number((err as { status?: number }).status)
          : undefined;
      const isRetryable = status === 503 || status === 500 || status === 502 || status === 504;
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 350 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

export function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403|not configured/i.test(raw)) {
    return {
      status: 403,
      message:
        "Gemini API authentication failed. Please verify your API key in Settings > Secrets.",
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return {
      status: 429,
      message:
        "Gemini free-tier rate limit reached. Wait a few seconds and try again, or switch to Low-Latency Flash-Lite mode.",
    };
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return {
      status: 404,
      message: `Requested Gemini model was unavailable: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || "Unexpected Gemini API error.",
  };
}

export async function runGeminiTask(params: {
  mode: GeminiMode;
  systemInstruction: string;
  prompt: string;
}): Promise<{
  text: string;
  model: string;
  mode: GeminiMode;
  latencyMs: number;
}> {
  const ai = createClient();
  const route = MODEL_ROUTING[params.mode];
  const startedAt = Date.now();

  const config: Record<string, unknown> = {
    systemInstruction: params.systemInstruction,
  };

  if (route.thinkingLevel) {
    config.thinkingConfig = {
      thinkingLevel: route.thinkingLevel,
    };
  }

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: route.model,
      contents: params.prompt,
      config,
    })
  );

  return {
    text: response.text ?? "",
    model: route.model,
    mode: params.mode,
    latencyMs: Date.now() - startedAt,
  };
}

export interface ChatHistoryItem {
  role: "user" | "model";
  text: string;
}

export async function runGeminiChatTurn(params: {
  mode: GeminiMode;
  systemInstruction: string;
  history: ChatHistoryItem[];
  message: string;
}): Promise<{
  text: string;
  model: string;
  mode: GeminiMode;
  latencyMs: number;
}> {
  const ai = createClient();
  const route = MODEL_ROUTING[params.mode];
  const startedAt = Date.now();

  const config: Record<string, unknown> = {
    systemInstruction: params.systemInstruction,
  };

  if (route.thinkingLevel) {
    config.thinkingConfig = {
      thinkingLevel: route.thinkingLevel,
    };
  }

  const mappedHistory = params.history
    .filter((item) => item.text.trim().length > 0)
    .map((item) => ({
      role: item.role,
      parts: [{ text: item.text }],
    }));

  const chat = ai.chats.create({
    model: route.model,
    history: mappedHistory,
    config,
  });

  const response = await withRetry(() =>
    chat.sendMessage({
      message: params.message,
    })
  );

  return {
    text: response.text ?? "",
    model: route.model,
    mode: params.mode,
    latencyMs: Date.now() - startedAt,
  };
}
