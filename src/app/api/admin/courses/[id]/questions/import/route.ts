import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { Course, Question, QuestionBank, objectIdOrNull } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { LEGACY_QUESTION_CSV_HEADERS, parseQuestionCsv, stringifyQuestionCsv, validateQuestionCsv } from "@/lib/question-csv";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 2_000;

function validateCsv(csv: string, existingQuestions: { question: string }[]) {
  const rows = parseQuestionCsv(csv);
  const [header, ...data] = rows;
  const normalizedHeader = header?.map((cell, index) => index === 0 ? cell.replace(/^\uFEFF/, "").trim() : cell.trim());
  if (!normalizedHeader || normalizedHeader.length !== LEGACY_QUESTION_CSV_HEADERS.length
    || !LEGACY_QUESTION_CSV_HEADERS.every((cell, index) => normalizedHeader[index] === cell)) {
    throw new Error(`CSV header must be exactly: ${LEGACY_QUESTION_CSV_HEADERS.join(",")}.`);
  }
  if (data.length > MAX_ROWS) throw new Error(`Imports are limited to ${MAX_ROWS.toLocaleString("en-US")} rows.`);

  const seen = new Set(existingQuestions.map((item) => item.question));
  const valid: Array<{ question: string; questionType: "MCQ" | "TF"; optionA: string; optionB: string; optionC: string; optionD: string; correctAnswer: string; explanation: string }> = [];
  const errors: string[] = [];
  let duplicates = 0;
  data.forEach((cells, index) => {
    const rowNumber = index + 2;
    if (cells.length !== LEGACY_QUESTION_CSV_HEADERS.length) {
      errors.push(`Row ${rowNumber}: expected 7 columns, found ${cells.length}.`);
      return;
    }
    const options = cells.slice(1, 5).map((cell) => cell.trim());
    if (options.some((option) => !option)) {
      errors.push(`Row ${rowNumber}: all four options are required.`);
      return;
    }
    if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== 4) {
      errors.push(`Row ${rowNumber}: all four options must be distinct.`);
      return;
    }
    const parsed = validateQuestionCsv(stringifyQuestionCsv([LEGACY_QUESTION_CSV_HEADERS, cells]));
    if (parsed.errors.length || parsed.questions.length !== 1) {
      errors.push(`Row ${rowNumber}: ${parsed.errors[0]?.replace(/^Row\s+\d+:\s*/i, "") ?? "invalid row."}`);
      return;
    }
    const question = parsed.questions[0];
    if (seen.has(question.question)) {
      duplicates += 1;
      return;
    }
    seen.add(question.question);
    valid.push({
      question: question.question,
      questionType: question.questionType === "TF" ? "TF" : "MCQ",
      optionA: question.optionA,
      optionB: question.optionB,
      optionC: question.optionC,
      optionD: question.optionD,
      correctAnswer: question.correctAnswer,
      explanation: question.explanation,
    });
  });
  return { valid, errors, duplicates, rows: data.length };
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
    if (!courseId || !await Course.exists({ _id: courseId })) return Response.json({ error: "Course not found." }, { status: 404 });
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "Send CSV import details." }, { status: 400 });
    const input = body as { csv?: unknown; confirm?: unknown };
    const csv = typeof input.csv === "string" ? input.csv : "";
    if (!csv.trim()) return Response.json({ error: "Choose a CSV file first." }, { status: 400 });
    if (Buffer.byteLength(csv, "utf8") > MAX_BYTES) return Response.json({ error: "CSV files must be 5 MB or smaller." }, { status: 413 });
    const existing = await Question.find({ courseId }).select("question").lean();
    let result: ReturnType<typeof validateCsv>;
    try {
      result = validateCsv(csv, existing.map((item) => ({ question: item.question })));
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "CSV could not be checked." }, { status: 400 });
    }
    if (input.confirm !== true) {
      return Response.json({
        validRows: result.valid.length,
        invalidRows: result.errors,
        duplicates: result.duplicates,
        detectedRows: result.rows,
      });
    }
    if (!result.valid.length) return Response.json({ error: "There are no valid new question rows to import.", duplicates: result.duplicates, errors: result.errors }, { status: 400 });

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const freshCourse = await Course.findById(courseId).select("_id").session(session).lean();
        if (!freshCourse) throw new Error("Course not found.");
        const freshQuestions = await Question.find({ courseId }).select("question").session(session).lean();
        const latest = validateCsv(csv, freshQuestions.map((item) => ({ question: item.question })));
        let bank = await QuestionBank.findOne({ courseId, source: "past_questions", year: null }).session(session);
        if (!bank) [bank] = await QuestionBank.create([{ courseId, source: "past_questions", year: null, name: "Course questions" }], { session });
        await Question.insertMany(latest.valid.map((question) => ({ ...question, courseId, bankId: bank._id })), { session });
        result = latest;
      });
    } finally {
      await session.endSession();
    }
    return Response.json({
      imported: result.valid.length,
      invalid: result.errors.length,
      duplicates: result.duplicates,
      errors: result.errors,
    }, { status: 201 });
  } catch (error) {
    console.error(`[admin-course-question-import] Import failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Question import failed. Please try again." }, { status: 503 });
  }
}
