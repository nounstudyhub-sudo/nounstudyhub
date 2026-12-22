import {
  parseQuestionCsv,
  QUESTION_CSV_HEADERS,
  stringifyQuestionCsv,
  validateQuestionCsv,
  type ImportedQuestion,
} from "@/lib/question-csv";

export const MAX_QUESTION_IMPORT_ROWS = 2_000;
export const MAX_QUESTION_IMPORT_BYTES = 5 * 1024 * 1024;

export type ExistingQuestionForDuplicateCheck = {
  question: string;
  questionType?: string;
  correctAnswer: string;
  optionA?: string | null;
  optionB?: string | null;
  optionC?: string | null;
  optionD?: string | null;
};

export type QuestionCsvDryRun = {
  totals: { rows: number; ready: number; needsFixing: number; duplicates: number };
  problems: { row: number; message: string }[];
  preview: ImportedQuestion[];
  readyQuestions: ImportedQuestion[];
  problemRows: string[][];
  header: string[];
};

function normalizedQuestionText(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[\W_]+/g, " ").trim().replace(/\s+/g, " ");
}

function duplicateKey(question: ExistingQuestionForDuplicateCheck) {
  const type = question.questionType?.toUpperCase() ?? "MCQ";
  const answer = type === "FBQ"
    ? question.correctAnswer
    : question[
      `option${question.correctAnswer.toUpperCase()}` as "optionA" | "optionB" | "optionC" | "optionD"
    ] ?? question.correctAnswer;
  return `${normalizedQuestionText(question.question)}\u0000${normalizedQuestionText(answer)}`;
}

function rowProblemMessage(error: string) {
  return error.replace(/^Row\s+\d+:\s*/i, "");
}

function exactHeader(cells: string[]) {
  const normalized = cells.map((cell, index) => (index === 0 ? cell.replace(/^\uFEFF/, "") : cell).trim());
  return normalized.length === QUESTION_CSV_HEADERS.length
    && QUESTION_CSV_HEADERS.every((header, index) => normalized[index] === header);
}

export function analyzeQuestionCsvDryRun(
  input: string,
  existingQuestions: ExistingQuestionForDuplicateCheck[] = [],
): QuestionCsvDryRun {
  let rows: string[][];
  try {
    rows = parseQuestionCsv(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : "CSV could not be parsed.";
    return {
      totals: { rows: 0, ready: 0, needsFixing: 1, duplicates: 0 },
      problems: [{ row: 0, message }],
      preview: [],
      readyQuestions: [],
      problemRows: [],
      header: [...QUESTION_CSV_HEADERS],
    };
  }

  const [header, ...dataRows] = rows;
  const result: QuestionCsvDryRun = {
    totals: { rows: dataRows.length, ready: 0, needsFixing: 0, duplicates: 0 },
    problems: [],
    preview: [],
    readyQuestions: [],
    problemRows: [],
    header: [...QUESTION_CSV_HEADERS],
  };

  if (!header || !exactHeader(header)) {
    result.totals.needsFixing = dataRows.length || 1;
    result.problems.push({
      row: 0,
      message: `CSV header must be exactly: ${QUESTION_CSV_HEADERS.join(",")}.`,
    });
    result.problemRows = dataRows;
    return result;
  }

  if (dataRows.length > MAX_QUESTION_IMPORT_ROWS) {
    result.totals.needsFixing = dataRows.length;
    result.problems.push({
      row: 0,
      message: `An import can contain no more than ${MAX_QUESTION_IMPORT_ROWS.toLocaleString("en-US")} question rows.`,
    });
    result.problemRows = dataRows;
    return result;
  }

  const seen = new Set(existingQuestions.map(duplicateKey));
  dataRows.forEach((cells, index) => {
    const parsed = validateQuestionCsv(stringifyQuestionCsv([header, cells]));
    if (parsed.errors.length || parsed.questions.length !== 1) {
      result.totals.needsFixing += 1;
      result.problems.push({
        row: index + 1,
        message: rowProblemMessage(parsed.errors[0] ?? "This row could not be validated."),
      });
      result.problemRows.push(cells);
      return;
    }

    const question = parsed.questions[0];
    if (seen.has(duplicateKey(question))) {
      result.totals.duplicates += 1;
      result.problems.push({
        row: index + 1,
        message: "This question duplicates an existing course question or another row in this file.",
      });
      return;
    }

    seen.add(duplicateKey(question));
    result.readyQuestions.push(question);
    result.totals.ready += 1;
    if (result.preview.length < 3) result.preview.push(question);
  });

  return result;
}
