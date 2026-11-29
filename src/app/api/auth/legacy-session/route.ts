import { getLegacyCurrentUser, publicUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getLegacyCurrentUser();
    return Response.json({ user: user ? publicUser(user) : null }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error(`[auth-legacy-session] Could not restore legacy session (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ user: null }, {
      headers: { "Cache-Control": "no-store" },
    });
  }
}
