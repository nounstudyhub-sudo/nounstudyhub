import { connectToDatabase } from "@/db";
import { MockAnswer, MockAttempt, objectIdOrNull } from "@/db/models";
import { requireUser } from "@/lib/auth";

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = await request.json().catch(() => null) as { attemptId?: unknown; questionId?: unknown; answer?: unknown; position?: unknown } | null;
    const attemptId = objectIdOrNull(body?.attemptId);
    if (!attemptId) return Response.json({ error: "Mock attempt not found." }, { status: 404 });
    if (typeof body?.answer !== "string") return Response.json({ error: "A valid answer is required." }, { status: 400 });
    await connectToDatabase();
    const attempt = await MockAttempt.findOne({ _id: attemptId, userId: user.id, submittedAt: null }).lean();
    if (!attempt) return Response.json({ error: "Mock attempt not found or already submitted." }, { status: 404 });

    let answerRow;
    if (typeof body.questionId === "string") {
      const questionId = objectIdOrNull(body.questionId);
      if (questionId) answerRow = await MockAnswer.findOne({ attemptId, questionId });
    }
    if (!answerRow && typeof body.position === "number") {
      answerRow = await MockAnswer.findOne({ attemptId, position: body.position });
    }
    if (!answerRow) return Response.json({ error: "Question not found in this mock." }, { status: 404 });
    answerRow.selectedAnswer = body.answer.trim() ? body.answer.trim().slice(0, 2000) : null;
    await answerRow.save();
    return Response.json({ saved: true });
  } catch (error) {
    if (error instanceof Error && error.message === "UNAUTHORIZED") return Response.json({ error: "Please log in." }, { status: 401 });
    return Response.json({ error: "Could not save this answer." }, { status: 503 });
  }
}
