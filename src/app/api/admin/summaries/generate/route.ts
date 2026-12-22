import { Course, CourseMaterialJob, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { connectToDatabase } from "@/db";
import { queueSummaryBatch, summaryFileHash } from "@/lib/summary-batch-jobs";
import { CourseMaterialChunk } from "@/db/models";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  let body: { courseId?: unknown };
  try {
    body = await request.json() as { courseId?: unknown };
  } catch {
    return Response.json({ error: "A course ID is required." }, { status: 400 });
  }
  const courseId = objectIdOrNull(body.courseId);
  if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
  await connectToDatabase();
  const course = await Course.findById(courseId).select("materialPdfUrl summaryPdfUrl").lean();
  if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
  const sourceUrl = course.materialPdfUrl ?? course.summaryPdfUrl;
  if (!sourceUrl) return Response.json({ error: "Upload a Course Material PDF before generating summaries." }, { status: 422 });
  const chunks = await CourseMaterialChunk.find({ courseId, sourceUrl }).select("text pageStart pageEnd").sort({ index: 1 }).lean();
  if (!chunks.length) return Response.json({ error: "The course PDF text has not been extracted yet." }, { status: 422 });
  try {
    const job = await CourseMaterialJob.findOne({ courseId, kind: "material", sourceUrl }).select("fileHash").lean();
    const fileHash = job?.fileHash ?? summaryFileHash(chunks);
    const batch = await queueSummaryBatch(courseId.toString(), fileHash);
    return Response.json({ batch, queued: batch.status === "queued" || batch.status === "processing" });
  } catch (error) {
    console.error("[summary-generate] Could not queue summary generation.", error);
    return Response.json({ error: "Could not start summary generation." }, { status: 500 });
  }
}
