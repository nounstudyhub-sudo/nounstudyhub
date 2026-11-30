import { getCurrentUser, publicUser } from "@/lib/auth";

export async function POST() {
  try {
    const user = await getCurrentUser();
    if (!user) return Response.json({ error: "Please sign in to continue." }, { status: 401 });
    return Response.json({
      profileComplete: true,
      redirectTo: "/dashboard",
      user: publicUser(user),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[auth-sync] Could not verify the Mongo app session:", error);
    return Response.json({ error: "Could not finish signing in. Please try again." }, { status: 503 });
  }
}
