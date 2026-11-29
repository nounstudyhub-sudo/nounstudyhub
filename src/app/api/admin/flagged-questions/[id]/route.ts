import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, FlaggedQuestion, Notification, Question, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";

type QuestionFields = {
  question: string;
  optionA: string | null;
  optionB: string | null;
  optionC: string | null;
  optionD: string | null;
  correctAnswer: string;
  explanation: string | null;
};

function validateQuestionFields(payload: Record<string, unknown>, questionType: string): QuestionFields | null {
  const question = typeof payload.question === "string" ? payload.question.trim() : "";
  const options = (["A", "B", "C", "D"] as const).map((letter) => {
    const option = payload[`option${letter}`];
    return typeof option === "string" ? option.trim() : "";
  });
  const correctAnswer = typeof payload.correctAnswer === "string" ? payload.correctAnswer.trim() : "";
  const explanation = typeof payload.explanation === "string" ? payload.explanation.trim() : "";
  if (!question || question.length > 4000 || !correctAnswer || correctAnswer.length > 2000 || explanation.length > 5000) return null;

  if (questionType === "MCQ") {
    if (options.some((option) => !option || option.length > 1000)
      || new Set(options.map((option) => option.toLowerCase())).size !== 4
      || !["A", "B", "C", "D"].includes(correctAnswer)) return null;
  } else if (questionType === "TF") {
    if (options[0] !== "True" || options[1] !== "False" || !["A", "B"].includes(correctAnswer)) return null;
  } else if (questionType !== "FBQ") {
    return null;
  }

  return {
    question,
    optionA: options[0] || null,
    optionB: options[1] || null,
    optionC: options[2] || null,
    optionD: options[3] || null,
    correctAnswer,
    explanation: explanation || null,
  };
}

function resolutionNotification(userId: unknown, questionText: string, courseCode: string) {
  const snippet = questionText.trim().slice(0, 100);
  return {
    userId,
    title: "Flagged Question Update",
    message: `Thank you! Your report for question '${snippet}' in ${courseCode} has been reviewed and updated.`,
    type: "flag_resolved",
    read: false,
    readAt: null,
    createdAt: new Date(),
  };
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const { id } = await params;
    const flagId = objectIdOrNull(id);
    if (!flagId) return Response.json({ error: "Flagged question not found." }, { status: 404 });

    const payload = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return Response.json({ error: "Invalid request payload." }, { status: 400 });
    }
    const action = payload.action;
    if (!["approve", "reject", "dismiss", "delete", "update"].includes(String(action))) {
      return Response.json({ error: "Choose approve, reject, dismiss, delete, or update." }, { status: 400 });
    }

    await connectToDatabase();
    const session = await mongoose.startSession();
    const outcome: { response: { status: string } | null; conflict: boolean } = { response: null, conflict: false };
    try {
      await session.withTransaction(async () => {
        const flag = await FlaggedQuestion.findById(flagId).session(session);
        if (!flag) return;
        if (!["pending", "raw_student_flag", "ready_for_approval"].includes(flag.status)) {
          outcome.conflict = true;
          outcome.response = { status: flag.status };
          return;
        }

        const question = await Question.findById(flag.questionId).session(session);
        if (!question) {
          if (action === "delete") {
            flag.status = "deleted";
            await flag.save({ session });
            outcome.response = { status: "deleted" };
            return;
          }
          throw new Error("The flagged question no longer exists.");
        }
        const course = await Course.findById(flag.courseId).select("code").session(session).lean();
        const courseCode = course?.code ?? "the course";
        const originalQuestion = question.question;

        if (action === "approve") {
          if (flag.status !== "ready_for_approval" || !flag.aiProposal) {
            throw new Error("This report does not have an AI proposal to approve.");
          }
          question.question = flag.aiProposal.question ?? question.question;
          question.questionType = flag.aiProposal.questionType ?? question.questionType;
          question.optionA = flag.aiProposal.optionA ?? null;
          question.optionB = flag.aiProposal.optionB ?? null;
          question.optionC = flag.aiProposal.optionC ?? null;
          question.optionD = flag.aiProposal.optionD ?? null;
          question.correctAnswer = flag.aiProposal.correctAnswer ?? question.correctAnswer;
          await question.save({ session });
          flag.status = "resolved";
        } else if (action === "update") {
          const fields = validateQuestionFields(payload, question.questionType);
          if (!fields) throw new Error("Check the question, all options, and correct answer before saving.");
          Object.assign(question, fields);
          await question.save({ session });
          flag.status = "resolved";
        } else if (action === "dismiss" || action === "reject") {
          flag.status = "dismissed";
        } else {
          await Question.deleteOne({ _id: flag.questionId }, { session });
          await FlaggedQuestion.updateMany({ questionId: flag.questionId }, { $set: { status: "deleted" } }, { session });
          outcome.response = { status: "deleted" };
          return;
        }

        await flag.save({ session });
        if (action === "approve" || action === "update" || action === "dismiss" || action === "reject") {
          await Notification.create([resolutionNotification(flag.userId, originalQuestion, courseCode)], { session });
        }
        outcome.response = { status: flag.status };
      });
    } finally {
      await session.endSession();
    }

    if (outcome.conflict) return Response.json({ error: "This flag has already been resolved." }, { status: 409 });
    const response = outcome.response;
    if (!response) return Response.json({ error: "Flagged question not found." }, { status: 404 });
    return Response.json({ id: flagId.toString(), status: response.status });
  } catch (error) {
    if (error instanceof Error && (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN")) {
      return Response.json({ error: "Admin access required." }, { status: 401 });
    }
    if (error instanceof Error && (error.message === "This report does not have an AI proposal to approve."
      || error.message === "The flagged question no longer exists."
      || error.message === "Check the question, all options, and correct answer before saving.")) {
      return Response.json({ error: error.message }, { status: 400 });
    }
    console.error(`[admin:flagged-question] Resolution failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not resolve flagged question." }, { status: 500 });
  }
}
