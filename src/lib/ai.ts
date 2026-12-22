import "server-only";
import { ApiError, FileState, GoogleGenAI, type Part } from "@google/genai";
import { connectToDatabase } from "@/db";
import { AiUsage } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { notifyAdminAiFailure } from "@/lib/notifications";

const DEFAULT_DAILY_LIMIT = 100;
const USAGE_RETENTION_DAYS = 90;

type AiFeature = "explain" | "chat" | "performance" | "practice";

type GenerateOptions = {
  feature: AiFeature;
  prompt: string;
  systemPrompt?: string;
  courseCode?: string;
  image?: AiMediaInput;
  media?: AiMediaInput[];
  responseMimeType?: "text/plain" | "application/json";
  maxOutputTokens?: number;
  validateJson?: (value: unknown) => boolean;
};

type AiMediaInput = {
  mimeType: string;
  data: string | Uint8Array | Blob;
  fileName?: string;
};

type AiMedia = {
  mimeType: string;
  data: string;
  byteLength: number;
  fileName?: string;
};

type UnifiedGenerateOptions = {
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  media?: AiMedia[];
  maxOutputTokens?: number;
  validateJson?: (value: unknown) => boolean;
  failureContext?: {
    source: "student" | "admin";
    feature: string;
    courseCode?: string;
  };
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
  groq: "llama-3.3-70b-versatile",
  openrouter: "meta-llama/llama-3.3-70b-instruct:free",
  gemini: "gemini-3.5-flash-lite",
};
const PROVIDER_TIMEOUT_MS = 25_000;
const FILE_UPLOAD_TIMEOUT_MS = 120_000;
const FILE_PROCESSING_TIMEOUT_MS = 120_000;
const MAX_INLINE_MEDIA_BYTES = 20 * 1024 * 1024;
const GEMINI_RETRY_DELAYS_MS = [1000, 2000, 4000] as const;
const GEMINI_FALLBACK_MODEL = "gemini-3.8-flash";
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

async function normalizeMedia(media: AiMediaInput[] = []): Promise<AiMedia[]> {
  const supportedMimeTypes = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "application/pdf",
  ]);
  const normalized: AiMedia[] = [];

  for (const item of media) {
    if (!supportedMimeTypes.has(item.mimeType)) {
      throw new Error("AI attachments must be PNG, JPEG, WebP, GIF, or PDF files.");
    }

    let bytes: Buffer;
    if (typeof item.data === "string") {
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(item.data)) {
        throw new Error("AI attachment data must be valid base64.");
      }
      bytes = Buffer.from(item.data, "base64");
    } else if (item.data instanceof Uint8Array) {
      bytes = Buffer.from(item.data);
    } else if (typeof Blob !== "undefined" && item.data instanceof Blob) {
      bytes = Buffer.from(await item.data.arrayBuffer());
    } else {
      throw new Error("AI attachment data must be a file, buffer, or base64 string.");
    }

    if (!bytes.length) throw new Error("AI attachments cannot be empty.");
    normalized.push({
      mimeType: item.mimeType,
      data: bytes.toString("base64"),
      byteLength: bytes.byteLength,
      ...(item.fileName ? { fileName: item.fileName.slice(0, 200) } : {}),
    });
  }

  return normalized;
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

function openAiContent(userPrompt: string, media: AiMedia[] = []) {
  const images = media.filter((item) => item.mimeType.startsWith("image/"));
  return images.length
    ? [
        { type: "text", text: userPrompt },
        ...images.map((image) => ({
          type: "image_url",
          image_url: { url: `data:${image.mimeType};base64,${image.data}` },
        })),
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
        { role: "user", content: openAiContent(options.userPrompt, options.media) },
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

function toArrayBuffer(bytes: Buffer) {
  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(bytes);
  return arrayBuffer;
}

async function geminiMediaPart(ai: GoogleGenAI, media: AiMedia): Promise<Part> {
  if (media.byteLength <= MAX_INLINE_MEDIA_BYTES) {
    return { inlineData: { mimeType: media.mimeType, data: media.data } };
  }

  const bytes = Buffer.from(media.data, "base64");
  const uploaded = await ai.files.upload({
    file: new Blob([toArrayBuffer(bytes)], { type: media.mimeType }),
    config: {
      mimeType: media.mimeType,
      ...(media.fileName ? { displayName: media.fileName } : {}),
      abortSignal: AbortSignal.timeout(FILE_UPLOAD_TIMEOUT_MS),
    },
  });
  let file = uploaded;
  const processingDeadline = Date.now() + FILE_PROCESSING_TIMEOUT_MS;
  while (file.state === FileState.PROCESSING && Date.now() < processingDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    if (!file.name) throw new Error("Gemini did not return a name for the uploaded file.");
    file = await ai.files.get({ name: file.name });
  }
  if (file.state === FileState.FAILED) {
    throw new Error(file.error?.message || "Gemini could not process the uploaded file.");
  }
  if (file.state === FileState.PROCESSING) {
    throw new Error("Gemini file processing timed out.");
  }
  if (!file.uri) throw new Error("Gemini did not return a URI for the uploaded file.");
  return { fileData: { fileUri: file.uri, mimeType: media.mimeType } };
}

function geminiErrorStatus(error: unknown) {
  if (error instanceof ProviderRequestError) return error.statusCode;
  if (error instanceof ApiError) return error.status;
  return error && typeof error === "object" && "status" in error && typeof error.status === "number"
    ? error.status
    : undefined;
}

function geminiRequestError(error: unknown) {
  if (error instanceof ProviderRequestError) return error;
  const status = geminiErrorStatus(error) ?? 502;
  if (status === 429) {
    return new ProviderRequestError(
      "Gemini free-tier rate limit reached. Please check your Google AI Studio quota or try again later.",
      status,
    );
  }
  const detail = error instanceof Error ? error.message : "The request failed.";
  return new ProviderRequestError(`Gemini request failed (HTTP ${status}): ${detail}`, status);
}

async function retryGeminiGenerateContent<T>(request: () => Promise<T>): Promise<T> {
  let retries = 0;
  while (true) {
    try {
      return await request();
    } catch (error) {
      const status = geminiErrorStatus(error);
      if ((status !== 429 && status !== 503) || retries >= GEMINI_RETRY_DELAYS_MS.length) {
        throw geminiRequestError(error);
      }

      const delay = GEMINI_RETRY_DELAYS_MS[retries];
      retries += 1;
      console.warn(`[ai] Gemini returned HTTP ${status}; retrying in ${delay}ms (${retries}/${GEMINI_RETRY_DELAYS_MS.length}).`);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

async function requestGemini(options: UnifiedGenerateOptions, apiKey: string, model: string) {
  const ai = new GoogleGenAI({ apiKey });
  try {
    const parts: Part[] = [{ text: options.userPrompt }];
    for (const media of options.media ?? []) {
      parts.push(await geminiMediaPart(ai, media));
    }
    const requestModel = async (modelName: string) => {
      const response = await retryGeminiGenerateContent(() => ai.models.generateContent({
        model: modelName,
        contents: [{ role: "user", parts }],
        config: {
          ...(options.systemPrompt?.trim() ? { systemInstruction: options.systemPrompt.trim() } : {}),
          maxOutputTokens: options.maxOutputTokens ?? 1024,
          ...(options.jsonMode ? { responseMimeType: "application/json" } : {}),
          abortSignal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        },
      }));
      return normalizeProviderText(response.text ?? "", options);
    };

    try {
      return await requestModel(model);
    } catch (error) {
      if (!(error instanceof ProviderRequestError)
        || (error.statusCode !== 503 && error.statusCode !== 429)
        || model === GEMINI_FALLBACK_MODEL) {
        throw error;
      }
      console.warn(`[ai] Gemini model ${model} remained unavailable; trying ${GEMINI_FALLBACK_MODEL}.`);
      return await requestModel(GEMINI_FALLBACK_MODEL);
    }
  } catch (error) {
    throw geminiRequestError(error);
  }
}

function providerConfigs(): ProviderConfig[] {
  const groqApiKey = process.env.GROQ_API_KEY?.trim() || undefined;
  const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() || undefined;
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || undefined;
  const groqModel = process.env.GROQ_MODEL?.trim() || DEFAULT_MODELS.groq;
  const configuredOpenRouterModel = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODELS.openrouter;
  const openRouterModel = configuredOpenRouterModel.endsWith(":free")
    ? configuredOpenRouterModel
    : `${configuredOpenRouterModel}:free`;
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
  return DEFAULT_PROVIDER_ORDER.map((provider) => byName[provider]);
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
      const retryable = provider.name !== "gemini"
        && error instanceof ProviderRequestError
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
  const media = options.media ?? [];
  const headingInstruction = "When prose study content includes major module or unit topics, format them with ## headings (for example, ## 1.0 Nature and Scope of Accounting). Format sub-topics with ### headings. Keep headings concise, bold in meaning, and title-cased. Never render a heading as only bold text or a plain paragraph.";
  options = {
    ...options,
    media,
    systemPrompt: [headingInstruction, options.systemPrompt?.trim()].filter(Boolean).join("\n\n"),
  };
  const providers = providerConfigs();
  const attempts: ProviderAttempt[] = [];
  const hasRawMedia = media.length > 0;
  if (hasRawMedia && !providers.some((provider) => provider.name === "gemini" && provider.apiKey)) {
    throw new AiRouteError("Raw PDF and image attachments require a configured GEMINI_API_KEY.", 503);
  }

  for (const [index, provider] of providers.entries()) {
    if (!provider.apiKey) {
      reportMissingKey(provider);
      const error = `${provider.keyName} is not configured`;
      attempts.push({ provider: provider.name, ok: false, error });
      continue;
    }

    if (hasRawMedia && provider.name !== "gemini") {
      attempts.push({ provider: provider.name, ok: false, error: "Raw media is routed directly to Gemini." });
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

  const providerLabels: Record<AiProvider, string> = {
    groq: "Groq",
    openrouter: "OpenRouter",
    gemini: "Gemini",
  };
  const providerErrors = attempts
    .filter((attempt) => !attempt.ok)
    .map((attempt) => ({
      provider: providerLabels[attempt.provider],
      error: attempt.error ?? "Request failed.",
    }));
  const aggregateError = DEFAULT_PROVIDER_ORDER
    .map((provider) => {
      const attempt = attempts.find((item) => item.provider === provider);
      return `${providerLabels[provider]}: ${attempt?.error ?? "Request failed."}`;
    })
    .join(" | ");
  if (options.failureContext && !hasRawMedia) {
    notifyAdminAiFailure({ ...options.failureContext, providerErrors });
  }
  throw new AiRouteError(aggregateError, 502);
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
  courseCode,
  image,
  media,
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
    const normalizedMedia = await normalizeMedia([
      ...(media ?? []),
      ...(image ? [image] : []),
    ]);
    const result = await generateAIResponse({
      systemPrompt,
      userPrompt: prompt,
      media: normalizedMedia,
      jsonMode: responseMimeType === "application/json",
      maxOutputTokens,
      validateJson,
      failureContext: {
        source: "student",
        feature,
        ...(courseCode ? { courseCode } : {}),
      },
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
