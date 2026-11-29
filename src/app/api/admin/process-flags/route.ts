import { connectToDatabase } from "@/db";
import { objectIdOrNull } from "@/db/models";
import { processFlagAudit } from "@/lib/flag-question-audit";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    await requireAdmin();
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const flagId = objectIdOrNull(body?.flagId);
    if (!flagId) return Response.json({ error: "A valid flag ID is required." }, { status: 400 });
    await connectToDatabase();
    const flag = await processFlagAudit(flagId.toString());
    if (!flag) return Response.json({ error: "Flagged question not found." }, { status: 404 });
    return Response.json({ flag, status: flag.status, origin: flag.origin });
  } catch (error) {
    if (error instanceof Error && (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN")) {
      return Response.json({ error: "Admin access required." }, { status: 401 });
    }
    console.error(`[process-flags] Could not process flag (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not process flagged question." }, { status: 500 });
  }
}
