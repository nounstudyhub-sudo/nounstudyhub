import { connectToDatabase } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { retryCourseMaterialExtraction } from "@/lib/course-material-jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  const { id } = await params;
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (body?.type !== "material" && body?.type !== "summary") {
    return Response.json({ error: "Material type must be material or summary." }, { status: 400 });
  }
  try {
    await connectToDatabase();
    const job = await retryCourseMaterialExtraction(id, body.type);
    return Response.json({ job });
  } catch (error) {
    console.error(`[study-materials] PDF extraction retry failed (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: error instanceof Error ? error.message : "Could not retry PDF extraction." }, { status: 400 });
  }
}
