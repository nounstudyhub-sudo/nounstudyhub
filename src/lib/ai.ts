import "server-only";
import { connectToDatabase } from "@/db";
import { AiUsage } from "@/db/models";
import { requireUser } from "@/lib/auth";

const DEFAULT_DAILY_LIMIT = 100;
const USAGE_RETENTION_DAYS = 90;

type AiFeature = "explain" | "chat" | "performance" | "practice";

type GenerateOptions = {
  feature: AiFeature;
  prompt: string;
  systemPrompt?: string;
  image?: { mimeType: string; data: string };
  responseMimeType?: "text/plain" | "application/json";
  maxOutputTokens?: number;
  validateJson?: (value: unknown) => boolean;
};

type UnifiedGenerateOptions = {
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  image?: { mimeType: string; data: string };
  maxOutputTokens?: number;
  validateJson?: (value: unknown) => boolean;
};

export type AiProvider = "groq" | "openrouter" | "gemini";
export type ProviderAttempt = { provider: AiProvider; ok: boolean; error?: string };
export type ProviderResult = { text: string; provider: AiProvider; priority: number; attempts: ProviderAttempt[] };

class ProviderRequestError extends Error {
  constructor(message: string, public readonly statusCode: number) {
    super(message);
    this.name = "ProviderRequestError";
  }
}

const DEFAULT_PROVIDER_ORDER: AiProvider[] = ["groq", "openrouter", "gemini"];
const PROVIDER_KEYS: Record<AiProvider, string> = {
  groq: "GROQ_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  gemini: "GEMINI_API_KEY",
};
const DEFAULT_MODELS: Record<AiProvider, string> = {
  groq: "openai/gpt-oss-120b",
  openrouter: "meta-llama/llama-3.3-70b-instruct",
  gemini: "gemini-3.6-flash",
};
const PROVIDER_TIMEOUT_MS = 25_000;
const MAX_RETRIES = 1;
const reportedMissingKeys = new Set<string>();

type ProviderConfig = {
  name: AiProvider;
  apiKey: string | undefined;
  keyName: string;
  model: string;
  request: (options: UnifiedGenerateOptions) => Promise<string>;
};

export class AiRouteError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "AiRouteError";
  }
}

function dailyLimit() {
  const configured = Number(process.env.AI_DAILY_LIMIT ?? DEFAULT_DAILY_LIMIT);
  return Number.isInteger(configured) && configured >= 0 ? configured : DEFAULT_DAILY_LIMIT;
}

export function stripMarkdownCodeFences(text: string) {
  return text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1").trim();
}

function normalizeProviderText(text: string, options: UnifiedGenerateOptions) {
  const jsonMode = Boolean(options.jsonMode);
  const normalized = jsonMode ? stripMarkdownCodeFences(text) : text.trim();
  if (!normalized) throw new Error("The AI provider returned an empty response.");
  if (jsonMode) {
    const parsed: unknown = JSON.parse(normalized);
    if ((!Array.isArray(parsed) && (typeof parsed !== "object" || parsed === null))
      || (options.validateJson && !options.validateJson(parsed))) {
      throw new Error("The AI provider returned JSON that did not match the expected response shape.");
    }
  }
  return normalized;
}

function openAiContent(userPrompt: string, image?: UnifiedGenerateOptions["image"]) {
  return image
    ? [
        { type: "text", text: userPrompt },
        { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.data}` } },
      ]
    : userPrompt;
}

async function requestOpenAiCompatible(options: UnifiedGenerateOptions, config: {
  provider: "groq" | "openrouter";
  apiKey: string;
  endpoint: string;
  model: string;
  attribution?: boolean;
}) {
  const response = await fetch(config.endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      ...(config.attribution ? {
        "X-Title": "NounStudyHub",
        ...(process.env.OPENROUTER_SITE_URL?.trim()
          ? { "HTTP-Referer": process.env.OPENROUTER_SITE_URL.trim() }
          : {}),
      } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      messages: [
        ...(options.systemPrompt?.trim() ? [{ role: "system", content: options.systemPrompt.trim() }] : []),
        { role: "user", content: openAiContent(options.userPrompt, options.image) },
      ],
      max_tokens: options.maxOutputTokens ?? 1024,
      ...(options.jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!response.ok) {
    throw new ProviderRequestError(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`, response.status);
  }

  const result = await response.json() as {
    choices?: { message?: { content?: string | { text?: string }[] | null } }[];
  };
  const content = result.choices?.[0]?.message?.content;
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("")
      : "";
  return normalizeProviderText(text, options);
}

async function requestGemini(options: UnifiedGenerateOptions, apiKey: string, model: string) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(options.systemPrompt?.trim()
          ? { systemInstruction: { parts: [{ text: options.systemPrompt.trim() }] } }
          : {}),
        contents: [{
          role: "user",
          parts: [
            { text: options.userPrompt },
            ...(options.image ? [{
              inline_data: { mime_type: options.image.mimeType, data: options.image.data },
            }] : []),
          ],
        }],
        generationConfig: {
          maxOutputTokens: options.maxOutputTokens ?? 1024,
          ...(options.jsonMode ? { responseMimeType: "application/json" } : {}),
        },
      }),
    },
  );
  if (!response.ok) {
    throw new ProviderRequestError(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}.`, response.status);
  }
  const result = await response.json() as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  return normalizeProviderText(text, options);
}

function orderedProviders(): AiProvider[] {
  const configured = process.env.AI_PROVIDER_ORDER?.split(",")
    .map((provider) => provider.trim().toLowerCase())
    .filter((provider): provider is AiProvider => DEFAULT_PROVIDER_ORDER.includes(provider as AiProvider));
  if (!configured?.length) return DEFAULT_PROVIDER_ORDER;
  return [...new Set(configured), ...DEFAULT_PROVIDER_ORDER.filter((provider) => !configured.includes(provider))];
}

function providerConfigs(): ProviderConfig[] {
  const groqApiKey = process.env.GROQ_API_KEY?.trim() || undefined;
  const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() || undefined;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || undefined;
  const groqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq;
  const openRouterModel = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODELS.openrouter;
  const geminiModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini;
  const byName: Record<AiProvider, ProviderConfig> = {
    groq: {
      name: "groq",
      apiKey: groqApiKey,
      keyName: PROVIDER_KEYS.groq,
      model: groqModel,
      request: (requestOptions) => requestOpenAiCompatible(requestOptions, {
        provider: "groq",
        apiKey: groqApiKey || "",
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        model: groqModel,
      }),
    },
    openrouter: {
      name: "openrouter",
      apiKey: openRouterApiKey,
      keyName: PROVIDER_KEYS.openrouter,
      model: openRouterModel,
      request: (requestOptions) => requestOpenAiCompatible(requestOptions, {
        provider: "openrouter",
        apiKey: openRouterApiKey || "",
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        model: openRouterModel,
        attribution: true,
      }),
    },
    gemini: {
      name: "gemini",
      apiKey: geminiApiKey,
      keyName: PROVIDER_KEYS.gemini,
      model: geminiModel,
      request: (requestOptions) => requestGemini(requestOptions, geminiApiKey || "", geminiModel),
    },
  };
  return orderedProviders().map((provider) => byName[provider]);
}

function safeProviderError(error: unknown, apiKey?: string) {
  let message = error instanceof Error ? error.message : "request failed";
  if (apiKey) {
    message = message.replaceAll(apiKey, "[REDACTED]");
    message = message.replaceAll(encodeURIComponent(apiKey), "[REDACTED]");
  }
  message = message.replace(/((?:key|token|api_key)=)[^&\s]+/gi, "$1[REDACTED]");
  message = message.replace(/Bearer\s+\S+/gi, "Bearer [REDACTED]");
  return message.slice(0, 250);
}

async function requestConfiguredProvider(provider: ProviderConfig, options: UnifiedGenerateOptions) {
  let retries = 0;
  while (true) {
    try {
      return await provider.request(options);
    } catch (error) {
      const retryable = error instanceof ProviderRequestError
        && (error.statusCode === 429 || error.statusCode >= 500);
      if (!retryable || retries >= MAX_RETRIES) throw error;
      retries += 1;
      console.warn(`[ai] ${provider.name} returned HTTP ${error.statusCode}; retrying once.`);
    }
  }
}

function reportMissingKey(provider: ProviderConfig) {
  if (reportedMissingKeys.has(provider.keyName)) return;
  reportedMissingKeys.add(provider.keyName);
  console.error(`[ai] Missing ${provider.keyName}; ${provider.name} is unavailable.`);
}

export function getAIProviderConfiguration() {
  return providerConfigs().map((provider, index) => ({
    provider: provider.name,
    priority: index + 1,
    configured: Boolean(provider.apiKey),
    model: provider.model,
  }));
}

export async function testAIProvider(providerName: AiProvider) {
  const provider = providerConfigs().find((item) => item.name === providerName);
  if (!provider) return { provider: providerName, configured: false, ok: false, error: "Unknown provider." };
  if (!provider.apiKey) {
    reportMissingKey(provider);
    return { provider: provider.name, configured: false, ok: false, model: provider.model, error: `${provider.keyName} is not configured.` };
  }
  const startedAt = Date.now();
  try {
    const response = await requestConfiguredProvider(provider, {
      systemPrompt: "Reply with OK.",
      userPrompt: "Test provider availability.",
      maxOutputTokens: 8,
    });
    return { provider: provider.name, configured: true, ok: Boolean(response), model: provider.model, latencyMs: Date.now() - startedAt };
  } catch (error) {
    const message = safeProviderError(error, provider.apiKey);
    console.error(`[ai-health] ${provider.name} provider failed: ${message}`);
    return { provider: provider.name, configured: true, ok: false, model: provider.model, latencyMs: Date.now() - startedAt, error: message };
  }
}

export async function generateAIResponse(options: UnifiedGenerateOptions): Promise<ProviderResult> {
  const headingInstruction = "When prose study content includes major module or unit topics, format them with ## headings (for example, ## 1.0 Nature and Scope of Accounting). Format sub-topics with ### headings. Keep headings concise, bold in meaning, and title-cased. Never render a heading as only bold text or a plain paragraph.";
  options = {
    ...options,
    systemPrompt: [headingInstruction, options.systemPrompt?.trim()].filter(Boolean).join("\n\n"),
  };
  const providers = providerConfigs();
  const attempts: ProviderAttempt[] = [];

  for (const [index, provider] of providers.entries()) {
    if (!provider.apiKey) {
      reportMissingKey(provider);
      const error = `${provider.keyName} is not configured`;
      attempts.push({ provider: provider.name, ok: false, error });
      continue;
    }

    try {
      const text = await requestConfiguredProvider(provider, options);
      attempts.push({ provider: provider.name, ok: true });
      return { text, provider: provider.name, priority: index + 1, attempts };
    } catch (error) {
      const message = safeProviderError(error, provider.apiKey);
      attempts.push({ provider: provider.name, ok: false, error: message });
      console.error(`[ai] ${provider.name} provider failed: ${message}`);
    }
  }

  if (providers.every((provider) => !provider.apiKey)) {
    throw new Error("No AI providers are configured. Set GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY.");
  }
  throw new Error("All configured AI providers failed.");
}

function usageWindow(now: Date) {
  const day = now.toISOString().slice(0, 10);
  const expiresAt = new Date(now);
  expiresAt.setUTCDate(expiresAt.getUTCDate() + USAGE_RETENTION_DAYS);
  return { day, expiresAt };
}

async function reserveUsage(userId: string, day: string, expiresAt: Date, limit: number) {
  try {
    await AiUsage.findOneAndUpdate(
      { userId, day },
      { $setOnInsert: { userId, day, count: 0, expiresAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  const updated = await AiUsage.findOneAndUpdate(
    { userId, day, count: { $lt: limit } },
    { $inc: { count: 1 } },
    { new: true },
  ).lean();

  return updated?.count ?? null;
}

export async function generateAiResponse({
  feature,
  prompt,
  systemPrompt,
  image,
  responseMimeType = "text/plain",
  maxOutputTokens = 1024,
  validateJson,
}: GenerateOptions) {
  const user = await requireUser();

  await connectToDatabase();
  const now = new Date();
  const { day, expiresAt } = usageWindow(now);
  const limit = dailyLimit();
  const used = await reserveUsage(user.id, day, expiresAt, limit);
  if (used === null) {
    throw new AiRouteError("Your daily AI request limit has been reached.", 429);
  }

  try {
    const result = await generateAIResponse({
      systemPrompt,
      userPrompt: prompt,
      image,
      jsonMode: responseMimeType === "application/json",
      maxOutputTokens,
      validateJson,
    });
    return {
      text: result.text,
      provider: result.provider,
      priority: result.priority,
      attempts: result.attempts,
      usage: { used, limit, remaining: Math.max(0, limit - used), day },
    };
  } catch (error) {
    if (error instanceof AiRouteError) throw error;
    console.error(`[ai:${feature}] Provider request failed (${error instanceof Error ? error.name : "unknown error"}).`);
    if (error instanceof Error && error.message.startsWith("No AI providers are configured.")) {
      throw new AiRouteError(error.message, 503);
    }
    throw new AiRouteError("The AI service could not complete this request. Please try again later.", 502);
  }
}

export function aiErrorResponse(error: unknown) {
  if (error instanceof AiRouteError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return Response.json({ error: "Please log in to use AI features." }, { status: 401 });
  }
  console.error(`[ai] Request failed (${error instanceof Error ? error.name : "unknown error"}).`);
  return Response.json({ error: "Could not process the AI request." }, { status: 500 });
}

export function aiText(value: unknown, maxLength: number) {
  return String(value ?? "").trim().slice(0, maxLength);
}
