import { authenticateUser, publicUser, safeText } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const identifier = safeText(body.identifier, 254).trim();
    const password = typeof body.password === "string" ? body.password : "";
    if (!identifier || !password) {
      return Response.json({ error: "Invalid username or password." }, { status: 401 });
    }

    const user = await authenticateUser(identifier, password);
    if (!user) return Response.json({ error: "Invalid username or password." }, { status: 401 });
    return Response.json({
      user: publicUser(user),
      requiresEmail: !user.emailVerified,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[legacy-check] Mongo account sign-in failed:", error);
    return Response.json({ error: "Could not sign in. Please try again." }, { status: 503 });
  }
}
