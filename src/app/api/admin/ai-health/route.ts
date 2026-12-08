import { requireAdmin } from "@/lib/auth";
import { getAIProviderConfiguration, testAIProvider, type AiProvider } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const providers: AiProvider[] = ["groq", "openrouter", "gemini"];

export async function GET() {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  const [configuration, results] = await Promise.all([
    Promise.resolve(getAIProviderConfiguration()),
    Promise.all(providers.map((provider) => testAIProvider(provider))),
  ]);
  return Response.json({
    order: configuration.map(({ provider, priority }) => ({ provider, priority })),
    providers: results,
    checkedAt: new Date().toISOString(),
  });
}
