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
};

type UnifiedGenerateOptions = {
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  image?: { mimeType: string; data: string };
  maxOutputTokens?: number;
};

type ProviderResult = { text: string; provider: "groq" | "openrouter" | "gemini" };

class ProviderRequestError extends Error {
  constructor(message: string, public readonly allowsFallback: boolean) {
    super(message);
    this.name = "ProviderRequestError";
  }
}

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

function normalizeProviderText(text: string, jsonMode: boolean) {
  const normalized = jsonMode ? stripMarkdownCodeFences(text) : text.trim();
  if (!normalized) throw new Error("The AI provider returned an empty response.");
  if (jsonMode) JSON.parse(normalized);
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
  timeoutMs: number;
  attribution?: boolean;
}) {
  const response = await fetch(config.endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(config.timeoutMs),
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
    const allowsFallback = response.status === 429
      || response.status >= 500
      || (Boolean(options.image) && (response.status === 400 || response.status === 415));
    throw new ProviderRequestError(`${config.provider} returned HTTP ${response.status}.`, allowsFallback);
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
  return normalizeProviderText(text, Boolean(options.jsonMode));
}

async function requestGemini(options: UnifiedGenerateOptions, apiKey: string) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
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
    throw new ProviderRequestError(`Gemini returned HTTP ${response.status}.`, false);
  }
  const result = await response.json() as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
  return normalizeProviderText(text, Boolean(options.jsonMode));
}

export async function generateAIResponse(options: UnifiedGenerateOptions): Promise<ProviderResult> {
  const headingInstruction = "When prose study content includes major module or unit topics, format them with ## headings (for example, ## 1.0 Nature and Scope of Accounting). Format sub-topics with ### headings. Keep headings concise, bold in meaning, and title-cased. Never render a heading as only bold text or a plain paragraph.";
  options = {
    ...options,
    systemPrompt: [headingInstruction, options.systemPrompt?.trim()].filter(Boolean).join("\n\n"),
  };
  const providers: {
    name: ProviderResult["provider"];
    apiKey: string | undefined;
    request: (apiKey: string) => Promise<string>;
  }[] = [
    {
      name: "groq",
      apiKey: process.env.GROQ_API_KEY?.trim(),
      request: (apiKey) => requestOpenAiCompatible(options, {
        provider: "groq",
        apiKey,
        endpoint: "https://api.groq.com/openai/v1/chat/completions",
        model: "llama-3.3-70b-versatile",
        timeoutMs: 15_000,
      }),
    },
    {
      name: "openrouter",
      apiKey: process.env.OPENROUTER_API_KEY?.trim(),
      request: (apiKey) => requestOpenAiCompatible(options, {
        provider: "openrouter",
        apiKey,
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        model: "meta-llama/llama-3.3-70b-instruct:free",
        timeoutMs: 20_000,
        attribution: true,
      }),
    },
    {
      name: "gemini",
      apiKey: process.env.GEMINI_API_KEY?.trim(),
      request: (apiKey) => requestGemini(options, apiKey),
    },
  ];
  const failures: string[] = [];

  for (const provider of providers) {
    if (!provider.apiKey) {
      failures.push(`${provider.name}: not configured`);
      continue;
    }

    try {
      return { text: await provider.request(provider.apiKey), provider: provider.name };
    } catch (error) {
      const message = error instanceof Error ? error.message : "request failed";
      failures.push(`${provider.name}: ${message}`);
      console.warn(`[ai] ${provider.name} provider failed (${message}).`);
      if (error instanceof ProviderRequestError && !error.allowsFallback) {
        throw new Error(`${provider.name} could not process the request (${message}).`);
      }
    }
  }

  if (providers.every((provider) => !provider.apiKey)) {
    throw new Error("No AI providers are configured. Set GROQ_API_KEY, OPENROUTER_API_KEY, or GEMINI_API_KEY.");
  }
  throw new Error(`All configured AI providers failed. ${failures.join(" ")}`);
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

export async function generateAiResponse({ feature, prompt, systemPrompt, image, responseMimeType = "text/plain", maxOutputTokens = 1024 }: GenerateOptions) {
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
    });
    return {
      text: result.text,
      provider: result.provider,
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
