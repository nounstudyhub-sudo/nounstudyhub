import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, Question, QuestionBank, objectIdOrNull, withId } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";

type QuestionInput = {
  question?: unknown;
  optionA?: unknown;
  optionB?: unknown;
  optionC?: unknown;
  optionD?: unknown;
  correctAnswer?: unknown;
  explanation?: unknown;
};

function validateQuestion(input: QuestionInput) {
  const question = safeText(input.question, 2000);
  const options = [input.optionA, input.optionB, input.optionC, input.optionD].map((value) => safeText(value, 500));
  const correctAnswer = typeof input.correctAnswer === "string" ? input.correctAnswer.trim().toUpperCase() : "";
  const explanation = safeText(input.explanation, 5000);
  if (!question) return { error: "Question text is required." as const };
  if (options.some((option) => !option)) return { error: "All four options are required." as const };
  if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== 4) {
    return { error: "All four options must be distinct." as const };
  }
  if (!["A", "B", "C", "D"].includes(correctAnswer)) return { error: "Choose the correct answer (A, B, C or D)." as const };
  return {
    question,
    optionA: options[0],
    optionB: options[1],
    optionC: options[2],
    optionD: options[3],
    correctAnswer,
    explanation,
  };
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
    const course = await Course.findById(courseId).select("_id").lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    const searchParams = new URL(request.url).searchParams;
    const page = Math.max(1, Math.floor(Number(searchParams.get("page")) || 1));
    const pageSize = 20;
    const query = searchParams.get("q")?.trim();
    const questionFilter = query ? { courseId, question: { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } } : { courseId };
    const [questions, total] = await Promise.all([
      Question.find(questionFilter).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
      Question.countDocuments(questionFilter),
    ]);
    return Response.json({ questions: questions.map(withId), total, page, pageSize });
  } catch {
    return Response.json({ error: "Could not load course questions." }, { status: 503 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
    const course = await Course.findById(courseId).select("_id").lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Send valid question details." }, { status: 400 });
    const value = validateQuestion(body as QuestionInput);
    if ("error" in value) return Response.json({ error: value.error }, { status: 400 });

    const session = await mongoose.startSession();
    let question: InstanceType<typeof Question> | null = null;
    try {
      await session.withTransaction(async () => {
        let bank = await QuestionBank.findOne({ courseId, source: "past_questions", year: null }).session(session);
        if (!bank) [bank] = await QuestionBank.create([{ courseId, source: "past_questions", year: null, name: "Course questions" }], { session });
        [question] = await Question.create([{
          ...value,
          courseId,
          bankId: bank._id,
          questionType: "MCQ",
        }], { session });
      });
    } finally {
      await session.endSession();
    }
    if (!question) return Response.json({ error: "Could not save question." }, { status: 503 });
    return Response.json({ question: withId(question.toObject()) }, { status: 201 });
  } catch (error) {
    console.error(`[admin-course-questions] Could not add question (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not save question." }, { status: 503 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    const body: unknown = await request.json();
    if (!courseId || !body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Question not found." }, { status: 404 });
    }
    const input = body as QuestionInput & { questionId?: unknown };
    const questionId = objectIdOrNull(input.questionId);
    if (!questionId) return Response.json({ error: "Question not found." }, { status: 404 });
    const value = validateQuestion(input);
    if ("error" in value) return Response.json({ error: value.error }, { status: 400 });
    const question = await Question.findOneAndUpdate(
      { _id: questionId, courseId },
      { $set: value },
      { new: true, runValidators: true },
    ).lean();
    if (!question) return Response.json({ error: "Question not found." }, { status: 404 });
    return Response.json({ question: withId(question) });
  } catch {
    return Response.json({ error: "Could not update question." }, { status: 503 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  try {
    await connectToDatabase();
    const { id } = await params;
    const courseId = objectIdOrNull(id);
    const questionId = objectIdOrNull(new URL(request.url).searchParams.get("questionId"));
    if (!courseId || !questionId) return Response.json({ error: "Question not found." }, { status: 404 });
    const deleted = await Question.findOneAndDelete({ _id: questionId, courseId }).lean();
    if (!deleted) return Response.json({ error: "Question not found." }, { status: 404 });
    return Response.json({ deleted: true });
  } catch {
    return Response.json({ error: "Could not delete question." }, { status: 503 });
  }
}
