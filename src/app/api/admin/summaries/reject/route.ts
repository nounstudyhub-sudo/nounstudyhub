import { connectToDatabase } from "@/db";
import { Module, Summary, SummaryBatch, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  let body: { courseId?: unknown; unitIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "A valid JSON request is required." }, { status: 400 });
  }
  const courseId = objectIdOrNull(body.courseId);
  if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
  await connectToDatabase();
  const moduleIds = await Module.find({ courseId }).distinct("_id");
  const unitFilter: Record<string, unknown> = { moduleId: { $in: moduleIds }, status: "draft" };
  if (Array.isArray(body.unitIds)) {
    const ids = body.unitIds.map((id) => objectIdOrNull(id)).filter((id): id is NonNullable<typeof id> => Boolean(id));
    unitFilter._id = { $in: ids };
  }
  await Summary.updateMany(unitFilter, { $set: { status: "rejected", updatedAt: new Date() } });
  await Module.updateMany({ courseId, status: "draft" }, { $set: { status: "rejected", updatedAt: new Date() } });
  const latestBatch = await SummaryBatch.findOne({ courseId }).sort({ createdAt: -1 });
  if (latestBatch) await SummaryBatch.updateOne({ _id: latestBatch._id }, { $set: { status: "failed", updatedAt: new Date() } });
  return Response.json({ rejected: true });
}
