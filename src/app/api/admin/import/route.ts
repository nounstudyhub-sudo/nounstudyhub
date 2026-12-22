import mongoose from "mongoose";
import { connectToDatabase } from "@/db";
import { AdminImport, Course, Question, QuestionBank, objectIdOrNull } from "@/db/models";
import { requireAdmin, safeText } from "@/lib/auth";
import { validateQuestionCsv } from "@/lib/question-csv";
import {
  analyzeQuestionCsvDryRun,
  MAX_QUESTION_IMPORT_BYTES,
  MAX_QUESTION_IMPORT_ROWS,
} from "@/lib/question-csv-dry-run";

type QuestionInput = {
  question: string;
  questionType: "MCQ" | "FBQ" | "TF";
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
};

function isQuestionInput(value: unknown): value is QuestionInput {
  if (!value || typeof value !== "object") return false;
  const question = value as Record<string, unknown>;
  return typeof question.question === "string"
    && ["MCQ", "FBQ", "TF"].includes(String(question.questionType))
    && ["optionA", "optionB", "optionC", "optionD", "correctAnswer", "explanation"]
      .every((key) => typeof question[key] === "string");
}

function validateSingleQuestion(question: QuestionInput) {
  const stem = question.question.trim();
  const options = [question.optionA, question.optionB, question.optionC, question.optionD].map((value) => value.trim());
  const answer = question.correctAnswer.trim();
  if (!stem) return "Question is required.";
  if (question.questionType === "MCQ") {
    if (options.some((option) => !option)) return "MCQs require four non-empty options.";
    if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== 4) return "MCQ options must be unique.";
    if (!["A", "B", "C", "D"].includes(answer.toUpperCase())) return "Choose the correct option.";
  } else if (question.questionType === "TF") {
    if (options[0].toLocaleLowerCase() !== "true" || options[1].toLocaleLowerCase() !== "false" || options[2] || options[3]) {
      return "True / False questions must use True and False as options A and B.";
    }
    if (!["A", "B"].includes(answer.toUpperCase())) return "Choose True or False as the correct answer.";
  } else if (!answer) {
    return "Provide the correct missing word or phrase.";
  }
  return "";
}

function questionDocument(question: QuestionInput) {
  const type = question.questionType;
  return {
    question: question.question.trim(),
    questionType: type,
    optionA: type === "FBQ" ? null : question.optionA.trim(),
    optionB: type === "FBQ" ? null : question.optionB.trim(),
    optionC: type === "MCQ" ? question.optionC.trim() : null,
    optionD: type === "MCQ" ? question.optionD.trim() : null,
    correctAnswer: type === "FBQ" ? question.correctAnswer.trim() : question.correctAnswer.trim().toUpperCase(),
    explanation: question.explanation.trim() || null,
  };
}

async function createQuestionBatch(courseId: mongoose.Types.ObjectId, year: number, questions: QuestionInput[]) {
  const session = await mongoose.startSession();
  let bankId = "";
  let imported = 0;
  try {
    await session.withTransaction(async () => {
      const bank = await QuestionBank.findOneAndUpdate(
        { courseId, year },
        { $setOnInsert: { courseId, year } },
        { upsert: true, new: true, setDefaultsOnInsert: true, session },
      );
      const inserted = await Question.insertMany(questions.map((question) => ({
        courseId,
        bankId: bank._id,
        ...questionDocument(question),
      })), { session });
      await AdminImport.create([{ courseId, bankId: bank._id, questionCount: inserted.length }], { session });
      bankId = bank._id.toString();
      imported = inserted.length;
    });
  } finally {
    await session.endSession();
  }
  if (!imported || !bankId) throw new Error("Question import transaction did not commit.");
  return { imported, bankId };
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
  } catch {
    return Response.json({ error: "Admin access required." }, { status: 401 });
  }

  try {
    const parsedBody: unknown = await request.json().catch(() => null);
    if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
      return Response.json({ error: "Request body must be a JSON object." }, { status: 400 });
    }
    const body = parsedBody as Record<string, unknown>;
    const courseId = objectIdOrNull(safeText(body.courseId, 50));
    const year = Number(body.year);
    const csv = String(body.csv ?? "");
    if (!courseId || !Number.isInteger(year) || year < 1900 || year > 2200) {
      return Response.json({ error: "Select a course and valid question-bank year." }, { status: 400 });
    }
    if (body.singleQuestion !== undefined) {
      if (!isQuestionInput(body.singleQuestion)) return Response.json({ error: "Question details are invalid." }, { status: 400 });
      const validationError = validateSingleQuestion(body.singleQuestion);
      if (validationError) return Response.json({ error: validationError }, { status: 400 });
      await connectToDatabase();
      if (!await Course.exists({ _id: courseId })) return Response.json({ error: "Course not found." }, { status: 404 });
      const { imported, bankId } = await createQuestionBatch(courseId, year, [body.singleQuestion]);
      return Response.json({ imported, invalid: 0, duplicates: 0, errors: [], bankId }, { status: 201 });
    }

    if (Buffer.byteLength(csv, "utf8") > MAX_QUESTION_IMPORT_BYTES) {
      return Response.json({ error: "CSV files must be 5 MB or smaller." }, { status: 413 });
    }
    await connectToDatabase();
    if (!await Course.exists({ _id: courseId })) return Response.json({ error: "Course not found." }, { status: 404 });
    if (body.dryRun === true || body.skipInvalid === true) {
      const existingQuestions = await Question.find({ courseId })
        .select("question questionType correctAnswer optionA optionB optionC optionD")
        .lean();
      const checked = analyzeQuestionCsvDryRun(csv, existingQuestions);
      if (body.dryRun === true) {
        return Response.json({
          totals: checked.totals,
          problems: checked.problems,
          preview: checked.preview,
          problemRows: checked.problemRows,
          header: checked.header,
        });
      }
      if (checked.problems.some((problem) => problem.row === 0)) {
        return Response.json({ error: "The CSV header or row limit is invalid.", errors: checked.problems.map((problem) => problem.message) }, { status: 400 });
      }
      if (checked.totals.needsFixing > 0 && body.skipInvalid !== true) {
        return Response.json({ error: "CSV contains invalid rows. Correct them before importing.", errors: checked.problems.map((problem) => problem.message) }, { status: 400 });
      }
      if (!checked.readyQuestions.length) {
        return Response.json({ error: "No new valid question rows are ready to import.", duplicates: checked.totals.duplicates }, { status: 400 });
      }
      const { imported, bankId } = await createQuestionBatch(
        courseId,
        year,
        checked.readyQuestions.map((question) => ({
          ...question,
          questionType: question.questionType,
        })),
      );
      return Response.json({
        imported,
        invalid: checked.totals.needsFixing,
        duplicates: checked.totals.duplicates,
        errors: checked.problems.map((problem) => `Row ${problem.row}: ${problem.message}`),
        bankId,
      }, { status: 201 });
    }

    const { questions: valid, errors, detected } = validateQuestionCsv(csv);
    if (detected > MAX_QUESTION_IMPORT_ROWS) return Response.json({ error: `An import can contain no more than ${MAX_QUESTION_IMPORT_ROWS.toLocaleString("en-US")} question rows.` }, { status: 413 });
    if (errors.length) return Response.json({ error: "CSV contains invalid rows. Correct them before importing.", detected, invalid: errors.length, errors }, { status: 400 });
    if (!valid.length) return Response.json({ error: "No question rows found in the CSV.", detected, errors: [] }, { status: 400 });
    const { imported, bankId } = await createQuestionBatch(courseId, year, valid);
    return Response.json({ imported, invalid: 0, errors: [], bankId }, { status: 201 });
  } catch (error) {
    console.error(`[admin:import] Question import failed (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Question import failed. Please retry." }, { status: 500 });
  }
}
