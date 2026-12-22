import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, Module, Notification, Summary, SummaryBatch, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { User, Favorite, CourseView, StudyProgress, MockAttempt } from "@/db/models";

export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  let body: { courseId?: unknown; unitIds?: unknown; notify?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "A valid JSON request is required." }, { status: 400 });
  }
  const courseId = objectIdOrNull(body.courseId);
  if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
  await connectToDatabase();
  const course = await Course.findById(courseId).select("code title").lean();
  if (!course) return Response.json({ error: "Course not found." }, { status: 404 });

  const selectedIds = Array.isArray(body.unitIds)
    ? body.unitIds.map((id) => objectIdOrNull(id)).filter((id): id is mongoose.Types.ObjectId => Boolean(id))
    : null;
  const moduleIds = await Module.find({ courseId }).distinct("_id");
  const publishedBeforeApproval = await Summary.exists({ moduleId: { $in: moduleIds }, status: "published" });
  const notifyFlag = typeof body.notify === "boolean"
    ? body.notify
    : !publishedBeforeApproval;
  if (!notifyFlag) {
    const latestBatch = await SummaryBatch.findOne({ courseId }).sort({ createdAt: -1 });
    if (latestBatch) await SummaryBatch.updateOne({ _id: latestBatch._id }, { $set: { notifiedStudentsAt: null, updatedAt: new Date() } });
  }
  const unitFilter: Record<string, unknown> = { moduleId: { $in: moduleIds }, status: "draft" };
  if (selectedIds) unitFilter._id = { $in: selectedIds };
  const session = await mongoose.startSession();
  let hadRevision = false;
  let batchId = "";
  try {
    await session.withTransaction(async () => {
      const draftUnits = await Summary.find(unitFilter).session(session);
      for (const unit of draftUnits) {
        if (unit.pendingRevision) continue;
        await unit.updateOne({
          status: "published",
          approvedAt: new Date(),
          approvedBy: null,
        }, { session });
      }
      await Module.updateMany(
        { courseId, status: "draft" },
        { $set: { status: "published", approvedAt: new Date(), approvedBy: null } },
        { session },
      );
      const revisions = await Summary.find({ moduleId: { $in: moduleIds }, pendingRevision: { $ne: null } }).session(session);
      for (const unit of revisions) {
        if (selectedIds && !selectedIds.some((id) => id.toString() === unit._id.toString())) continue;
        const revision = unit.pendingRevision as Record<string, unknown> | null;
        if (!revision) continue;
        hadRevision = true;
        await unit.updateOne({
          title: revision.title,
          content: revision.content,
          blocks: revision.blocks,
          status: "published",
          source: "ai",
          aiProvider: revision.aiProvider,
          aiPriority: revision.aiPriority,
          generatedAt: revision.generatedAt,
          sourceFileHash: revision.sourceFileHash,
          sourcePages: revision.sourcePages ?? [],
          approvedAt: new Date(),
          approvedBy: null,
          pendingRevision: null,
          coverage: revision.coverage,
          needsReview: revision.needsReview ?? [],
        }, { session });
      }
      const latestBatch = await SummaryBatch.findOne({ courseId }).sort({ createdAt: -1 }).session(session);
      if (latestBatch) {
        batchId = latestBatch._id.toString();
        await SummaryBatch.updateOne({ _id: latestBatch._id }, { $set: { status: "approved", notifiedStudentsAt: new Date(), updatedAt: new Date() } }, { session });
      }
    });
  } finally {
    await session.endSession();
  }

  if (!notifyFlag) return Response.json({ published: true, notifiedStudents: 0 });
  const scope = process.env.SUMMARY_NOTIFY_SCOPE?.trim().toLowerCase() === "all" ? "all" : "interested";
  let studentIds: mongoose.Types.ObjectId[] = [];
  if (scope === "all") {
    const users = await User.find({ role: "student", isActive: { $ne: false } }).select("_id").lean();
    studentIds = users.map((user) => user._id);
  } else {
    const [favorites, views, progress, attempts] = await Promise.all([
      Favorite.find({ courseId }).distinct("userId"),
      CourseView.find({ courseId }).distinct("userId"),
      StudyProgress.find({ courseId }).distinct("userId"),
      MockAttempt.find({ courseId, submittedAt: { $ne: null } }).distinct("userId"),
    ]);
    studentIds = [...new Set([...favorites, ...views, ...progress, ...attempts].map((id) => id.toString()))]
      .map((id) => objectIdOrNull(id))
      .filter((id): id is mongoose.Types.ObjectId => Boolean(id));
  }
  const message = `${course.code} summary has been ${hadRevision ? "updated" : "added"}.`;
  for (const studentId of studentIds) {
    if (batchId) {
      const exists = await Notification.exists({
        recipientType: "student",
        recipientId: studentId,
        type: "summary_added",
        "meta.batchId": batchId,
      });
      if (exists) continue;
    }
    await createNotification("summary-approved", {
      recipientType: "student",
      recipientId: studentId,
      type: "summary_added",
      title: hadRevision ? "Course summary updated" : "Course summary added",
      message,
      link: `/courses/${courseId.toString()}`,
      meta: { courseId: courseId.toString(), courseCode: course.code, courseTitle: course.title, batchId },
    });
  }
  return Response.json({ published: true, notifiedStudents: studentIds.length });
}
