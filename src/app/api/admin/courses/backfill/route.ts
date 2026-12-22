import { connectToDatabase } from "@/db";
import { Course } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { retryCourseMaterialExtraction } from "@/lib/course-material-jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  try {
    await connectToDatabase();
    const courses = await Course.find({
      $or: [{ materialPdfUrl: { $exists: true, $ne: "" } }, { summaryPdfUrl: { $exists: true, $ne: "" } }],
    }).select("_id code materialPdfUrl summaryPdfUrl").lean();

    const targets = courses.flatMap((course) => [
      ...(course.materialPdfUrl?.trim() ? [{ courseId: course._id.toString(), code: course.code, type: "material" as const }] : []),
      ...(course.summaryPdfUrl?.trim() ? [{ courseId: course._id.toString(), code: course.code, type: "summary" as const }] : []),
    ]);
    await Promise.all(targets.map((target) => retryCourseMaterialExtraction(target.courseId, target.type)));

    return Response.json({
      started: targets.length,
      targets: targets.map((target) => ({ courseId: target.courseId, code: target.code, type: target.type })),
    });
  } catch (error) {
    console.error("[study-materials] Could not start PDF backfill.", error);
    return Response.json({ error: "Could not start the PDF backfill." }, { status: 500 });
  }
}
