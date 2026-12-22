import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, FlaggedQuestion, Question, QuestionBank, User, idString, objectIdOrNull, withId } from "@/db/models";
import { requireUser, safeText } from "@/lib/auth";
import { processFlagAudit } from "@/lib/flag-question-audit";
import { createNotification } from "@/lib/notifications";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    let payload: unknown;
    try { payload = await request.json(); }
    catch { return Response.json({ error: "Invalid JSON payload." }, { status: 400 }); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return Response.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const { questionId, courseId, userId, reason, note } = payload as Record<string, unknown>;
    const questionObjectId = objectIdOrNull(questionId);
    const courseObjectId = objectIdOrNull(courseId);
    if (!questionObjectId || !courseObjectId) {
      return Response.json({ error: "A valid question and course are required." }, { status: 400 });
    }
    if (userId !== user.id) return Response.json({ error: "You can only flag questions for your account." }, { status: 403 });

    await connectToDatabase();
    const reporter = await User.findById(user._id).select("_id username email").lean();
    if (!reporter) return Response.json({ error: "Please log in to flag a question." }, { status: 401 });
    const question = await Question.findOne({ _id: questionObjectId, courseId: courseObjectId }).select("bankId").lean();
    if (!question) return Response.json({ error: "Question not found for this course." }, { status: 404 });

    const existing = await FlaggedQuestion.findOne({ questionId: questionObjectId, userId: reporter._id }).lean();
    if (existing) return Response.json({ flag: withId(existing), alreadyFlagged: true });

    const [course, bank] = await Promise.all([
      Course.findById(courseObjectId).select("code").lean(),
      QuestionBank.findById(question.bankId).select("year").lean(),
    ]);
    if (!course || !bank) return Response.json({ error: "Course or question-bank details could not be found." }, { status: 404 });

    const session = await mongoose.startSession();
    const responseFlag: { value: { id: string; [key: string]: unknown } | null } = { value: null };
    try {
      await session.withTransaction(async () => {
        const [flag] = await FlaggedQuestion.create([{
          questionId: questionObjectId,
          courseId: courseObjectId,
          userId: reporter._id,
          reason: safeText(reason, 160) || "Flagged during mock",
          note: safeText(note, 300) || null,
          status: "raw_student_flag",
          origin: "RAW_FALLBACK",
        }], { session });
        responseFlag.value = withId(flag.toObject());
      });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === 11000) {
        const duplicate = await FlaggedQuestion.findOne({ questionId: questionObjectId, userId: reporter._id }).lean();
        if (duplicate) return Response.json({ flag: withId(duplicate), alreadyFlagged: true });
      }
      throw error;
    } finally {
      await session.endSession();
    }
    const createdFlag = responseFlag.value;
    if (!createdFlag) throw new Error("Flag submission transaction did not commit.");
    const notificationCreated = await createNotification("mock-flag", {
      recipientType: "admin",
      recipientId: null,
      type: "question_flagged",
      title: "New flagged question",
      message: `${reporter.username} flagged a question in ${course.code}: ${safeText(reason, 160) || "Flagged during mock"}${safeText(note, 300) ? ` — ${safeText(note, 300)}` : ""}`,
      link: `/admin/flagged-questions?flagId=${createdFlag.id}`,
      meta: {
        flagId: createdFlag.id,
        questionId: idString(questionObjectId),
        courseId: idString(courseObjectId),
        courseCode: course.code,
        reporterId: reporter._id,
        reporterUsername: reporter.username,
        reporterEmail: reporter.email ?? null,
        bankYear: bank.year,
      },
    });
    if (!notificationCreated) {
      console.error("[NotifyAdminFlagError]", new Error(`Could not create admin notification for flag ${createdFlag.id}.`));
    }
    let processedFlag = createdFlag;
    try {
      const audited = await processFlagAudit(createdFlag.id);
      if (audited) processedFlag = withId(audited);
    } catch (error) {
      console.error(`[mock:flag] Could not process flag ${createdFlag.id}; preserving raw report (${error instanceof Error ? error.name : "unknown error"}).`);
    }
    return Response.json({ flag: processedFlag, alreadyFlagged: false }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return Response.json({ error: "Please log in to flag a question." }, { status: 401 });
    return Response.json({ error: "Could not flag this question." }, { status: 500 });
  }
}
