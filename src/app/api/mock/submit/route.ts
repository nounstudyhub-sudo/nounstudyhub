import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, MockAnswer, MockAttempt, idString, objectIdOrNull, withId } from "@/db/models";
import { requireUser } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { recomputeLeaderboardsAfterMock } from "@/lib/leaderboard-events";

export const runtime = "nodejs";
export const maxDuration = 60;

type MockResult = {
  id: string;
  userId: string;
  courseId: string;
  totalQuestions: number;
  correctAnswers: number;
  unanswered: number;
  percentage: number;
  timeUsed: number;
};

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    let payload: unknown;
    try { payload = await request.json(); }
    catch { return Response.json({ error: "Invalid JSON payload." }, { status: 400 }); }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return Response.json({ error: "Invalid request payload." }, { status: 400 });
    const { attemptId, answers, timeUsed } = payload as Record<string, unknown>;
    if (typeof attemptId !== "string" || !objectIdOrNull(attemptId)) return Response.json({ error: "A valid mock attempt ID is required." }, { status: 400 });
    if (!Number.isInteger(timeUsed) || Number(timeUsed) < 1 || Number(timeUsed) > 86400) return Response.json({ error: "Time used must be a positive integer number of seconds." }, { status: 400 });
    if (!Array.isArray(answers) || answers.length > 100 || !answers.every((answer) =>
      answer && typeof answer === "object" && !Array.isArray(answer) &&
      typeof answer.questionId === "string" && answer.questionId.length <= 64 &&
      typeof answer.selectedOption === "string" && answer.selectedOption.length <= 2000
    )) return Response.json({ error: "Answers must be a list of question IDs and selected options." }, { status: 400 });
    const submittedAnswers = new Map((answers as { questionId: string; selectedOption: string }[]).map(({ questionId, selectedOption }) => [questionId, selectedOption]));
    if (submittedAnswers.size !== answers.length) return Response.json({ error: "Each question may only be answered once." }, { status: 400 });
    await connectToDatabase();
    const attemptObjectId = objectIdOrNull(attemptId);
    if (!attemptObjectId) return Response.json({ error: "Mock attempt not found." }, { status: 404 });

    const session = await mongoose.startSession();
    const outcome: { result: MockResult | null } = { result: null };
    let courseIdForNotification = "";
    let isLeaderboardAttempt = false;
    const coursesBeforeSubmit = await MockAttempt.distinct("courseId", {
      userId: user._id,
      submittedAt: { $type: "date" },
      $or: [{ type: "PAST_QUESTION" }, { type: { $exists: false } }],
    });
    let newlySubmitted = false;
    try {
      await session.withTransaction(async () => {
        const attempt = await MockAttempt.findOne({ _id: attemptObjectId, userId: user.id }).session(session);
        if (!attempt) return;
        courseIdForNotification = idString(attempt.courseId);
        isLeaderboardAttempt = !attempt.type || attempt.type === "PAST_QUESTION";
        if (!attempt.submittedAt) {
          const answerRows = await MockAnswer.find({ attemptId: attempt._id }).session(session);
          if (!answerRows.length) throw new Error("No saved answers found for this attempt.");
          let correct = 0;
          let unanswered = 0;
          const answerUpdates = [];
          for (const row of answerRows) {
            const questionId = row.questionId.toString();
            const isFillInBlank = row.questionType === "FBQ";
            const supplied = submittedAnswers.get(questionId);
            const allowedOptions = row.questionType === "TF" ? ["A", "B"] : ["A", "B", "C", "D"];
            const selected = isFillInBlank
              ? typeof supplied === "string" && supplied.trim() ? supplied : null
              : supplied && allowedOptions.includes(supplied) ? supplied : null;
            if (!selected) unanswered += 1;
            const isCorrect = isFillInBlank
              ? selected !== null && selected.trim().toLowerCase() === row.correctAnswer.trim().toLowerCase()
              : selected === row.correctAnswer;
            if (isCorrect) correct += 1;
            answerUpdates.push({
              updateOne: {
                filter: { _id: row._id },
                update: { $set: { selectedAnswer: selected } },
              },
            });
          }
          await MockAnswer.bulkWrite(answerUpdates, { session, ordered: false });
          attempt.correctAnswers = correct;
          attempt.unanswered = unanswered;
          attempt.percentage = attempt.totalQuestions ? Math.round((correct / attempt.totalQuestions) * 100) : 0;
          const elapsedAtServer = Math.floor((Date.now() - attempt.startedAt.getTime()) / 1000);
          attempt.timeUsed = Math.max(1, Math.min(Number(timeUsed), attempt.timeLimit * 60, elapsedAtServer));
          attempt.submittedAt = new Date();
          newlySubmitted = true;
          await attempt.save({ session });
        }
        outcome.result = {
          ...withId(attempt.toObject()),
          userId: idString(attempt.userId),
          courseId: idString(attempt.courseId),
        } as MockResult;
      });
    } finally { await session.endSession(); }

    const result = outcome.result;
    if (!result) return Response.json({ error: "Mock attempt not found." }, { status: 404 });
    if (newlySubmitted) {
      const course = await Course.findById(courseIdForNotification).select("code").lean();
      await createNotification("mock-submit", {
        recipientType: "admin",
        recipientId: null,
        type: "mock_submitted",
        title: "Mock submitted",
        message: `${user.username} completed a ${result.totalQuestions}-question ${course?.code ?? "course"} mock with ${result.percentage}%.`,
        link: "/admin/dashboard",
        meta: {
          studentId: user._id,
          username: user.username,
          courseId: result.courseId,
          courseCode: course?.code ?? null,
          attemptId: result.id,
          score: result.percentage,
        },
      });
      if (isLeaderboardAttempt) {
        const reachedFiveCourses = coursesBeforeSubmit.length < 5
          && !coursesBeforeSubmit.some((courseId) => idString(courseId) === courseIdForNotification)
          && coursesBeforeSubmit.length + 1 >= 5;
        try {
          await recomputeLeaderboardsAfterMock(user._id.toString(), result.id, reachedFiveCourses);
        } catch (error) {
          console.error(`[leaderboard-event] Recompute failed after mock ${result.id}:`, error);
        }
      }
    }
    return Response.json({ result });
  } catch (error) {
    console.error("Could not submit mock.", error);
    return Response.json({ error: "Could not submit mock." }, { status: 500 });
  }
}
