import { clearSession } from "@/lib/auth";

export async function POST() {
  try {
    await clearSession();
    return Response.json({ ok: true });
  } catch (error) {
    console.error(`[auth-logout] Could not clear all auth sessions (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not sign out completely. Please try again." }, { status: 503 });
  }
}
