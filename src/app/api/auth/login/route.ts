import { authenticateUser, publicUser, safeText } from "@/lib/auth";
import { getStudentRedirect } from "@/lib/auth/redirect";

export async function POST(request: Request) {
  try {
    const body = await request.json() as Record<string, unknown>;
    const identifier = safeText(body.identifier ?? body.username, 254).trim();
    const password = String(body.password ?? "");
    if (!identifier || !password || password.length > 1024) {
      return Response.json({ error: "Enter your username or email and password." }, { status: 400 });
    }
    const user = await authenticateUser(identifier, password);
    if (!user) return Response.json({ error: "Invalid username or password." }, { status: 401 });
    return Response.json({
      ok: true,
      user: publicUser(user),
      requiresEmail: !user.emailVerified,
      redirectTo: getStudentRedirect(body.next),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[auth-login] Error during MongoDB sign-in:", error);
    return Response.json({ error: "Could not sign in. Please check your credentials and try again." }, { status: 500 });
  }
}
