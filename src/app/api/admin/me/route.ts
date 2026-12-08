import { requireAdmin } from "@/lib/auth";
import { AdminAuthorizationError } from "@/lib/auth/requireAdmin";
import { getAdminDisplayName } from "@/lib/admin-display-name";

export async function GET() {
  try {
    const { profile } = await requireAdmin();
    return Response.json({ adminUser: { role: profile.role, displayName: getAdminDisplayName() } });
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error(`[admin-me] Could not verify admin session: ${error instanceof Error ? error.name : "unknown error"}`);
    return Response.json({ error: "Could not verify admin session." }, { status: 503 });
  }
}
