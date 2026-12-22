import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { AiSummaryJob, Course, CourseMaterialChunk, Question, QuestionBank, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { generateAIResponse } from "@/lib/ai";
import { dedupeAiSummaryQuestions, isAiSummaryResponse } from "@/lib/ai-summary-questions";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }
  const { id } = await params;
  const courseId = objectIdOrNull(id);
  if (!courseId) return Response.json({ error: "Course not found." }, { status: 404 });
  try {
    await connectToDatabase();
    const course = await Course.findById(courseId).select("code title materialPdfUrl summaryPdfUrl").lean();
    if (!course) return Response.json({ error: "Course not found." }, { status: 404 });
    const chunks = await Promise.all((["summary", "material"] as const).map(async (kind) => {
      const sourceUrl = kind === "summary" ? course.summaryPdfUrl : course.materialPdfUrl;
      if (!sourceUrl) return [];
      return CourseMaterialChunk.find({ courseId, kind, sourceUrl })
        .select("kind pageStart pageEnd text")
        .sort({ index: 1 })
        .limit(14)
        .lean();
    }));
    const contextChunks = [...chunks[0], ...chunks[1]];
    if (!contextChunks.length) {
      const job = await AiSummaryJob.findOneAndUpdate(
        { courseId },
        { $set: { status: "no_source", error: "No extracted course PDF text is available.", completedAt: new Date(), updatedAt: new Date() } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      return Response.json({ job, error: "No extracted course PDF text is available." }, { status: 422 });
    }
    const validPages = new Set(contextChunks.flatMap((chunk) => [chunk.pageStart, chunk.pageEnd]));
    const contextText = contextChunks
      .map((chunk) => `[${chunk.kind === "summary" ? "Summary PDF" : "Course material PDF"}, page ${chunk.pageStart}${chunk.pageEnd === chunk.pageStart ? "" : `-${chunk.pageEnd}`}]\n${chunk.text}`)
      .join("\n\n")
      .slice(0, 11_000);
    const now = new Date();
    await AiSummaryJob.findOneAndUpdate(
      { courseId },
      { $set: { status: "processing", sourceMaterialUrl: course.materialPdfUrl ?? null, sourceSummaryUrl: course.summaryPdfUrl ?? null, error: null, startedAt: now, updatedAt: now } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    const count = 20;
    const result = await generateAIResponse({
      failureContext: { source: "admin", feature: "summary_question_generation", courseCode: course.code },
      jsonMode: true,
      maxOutputTokens: 7000,
      validateJson: (value) => isAiSummaryResponse(value, count, validPages),
      systemPrompt: "Create accurate, exam-ready questions grounded only in supplied course PDF excerpts.",
      userPrompt: [
        `Generate exactly ${count} distinct questions for ${course.code} — ${course.title}.`,
        "Use only concepts supported by the excerpts. Every question must cite page numbers that appear in the supplied labels.",
        "Balance MCQ, true/false, and fill-in-the-blank questions. Use the exact JSON shape.",
        "Return only JSON: {\"questions\":[{\"questionType\":\"MCQ|TF|FBQ\",\"question\":\"...\",\"optionA\":\"...\",\"optionB\":\"...\",\"optionC\":\"...\",\"optionD\":\"...\",\"correctAnswer\":\"A|B|C|D or text\",\"explanation\":\"...\",\"sourcePages\":[1]}]}",
        `Course PDF excerpts:\n<course_materials>\n${contextText}\n</course_materials>`,
      ].join("\n\n"),
    });
    const parsed: unknown = JSON.parse(result.text);
    if (!isAiSummaryResponse(parsed, count, validPages)) throw new Error("The generated questions failed validation.");
    const existingBank = await QuestionBank.findOne({ courseId, source: "ai_summary" }).select("_id").lean();
    const existing = existingBank ? await Question.find({ bankId: existingBank._id }).select("question").lean() : [];
    const unique = dedupeAiSummaryQuestions(parsed.questions, existing.map((question) => question.question));
    if (unique.length < 10) throw new Error("Too many generated questions duplicate the existing AI summary bank.");

    const session = await mongoose.startSession();
    let bankId = "";
    try {
      await session.withTransaction(async () => {
        const bank = await QuestionBank.findOneAndUpdate(
          { courseId, source: "ai_summary" },
          { $set: { courseId, year: null, name: "AI generated summary", source: "ai_summary" } },
          { upsert: true, new: true, setDefaultsOnInsert: true, session },
        );
        await Question.deleteMany({ bankId: bank._id }, { session });
        await Question.insertMany(unique.map((question) => ({
          courseId,
          bankId: bank._id,
          sourceType: "ai_summary",
          aiProvider: result.provider,
          aiPriority: result.priority,
          aiAttempts: result.attempts,
          sourcePages: question.sourcePages,
          question: question.question,
          questionType: question.questionType,
          optionA: question.questionType === "FBQ" ? null : question.optionA,
          optionB: question.questionType === "FBQ" ? null : question.optionB,
          optionC: question.questionType === "MCQ" ? question.optionC : null,
          optionD: question.questionType === "MCQ" ? question.optionD : null,
          correctAnswer: question.correctAnswer,
          explanation: question.explanation,
        })), { session });
        await AiSummaryJob.updateOne(
          { courseId },
          { $set: { status: "complete", bankId: bank._id, generatedCount: unique.length, aiProvider: result.provider, aiPriority: result.priority, attempts: result.attempts, error: null, completedAt: new Date(), updatedAt: new Date() } },
          { session },
        );
        bankId = bank._id.toString();
      });
    } finally {
      await session.endSession();
    }
    return Response.json({ bankId, generatedCount: unique.length, provider: result.provider, job: await AiSummaryJob.findOne({ courseId }).lean() });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not generate AI summary questions.";
    await AiSummaryJob.findOneAndUpdate(
      { courseId },
      { $set: { status: "failed", error: message.slice(0, 300), completedAt: new Date(), updatedAt: new Date() } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    console.error(`[ai-summary] Course ${courseId} generation failed (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: "AI summary questions could not be generated. Check provider health and retry." }, { status: 502 });
  }
}
