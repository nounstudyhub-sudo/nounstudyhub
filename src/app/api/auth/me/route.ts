import { getCurrentUser, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return Response.json(
      { user: user ? publicUser(user) : null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[auth-me] Failed to load Mongo app session:", error);
    return Response.json(
      { error: "Could not verify your session. Please try again." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
