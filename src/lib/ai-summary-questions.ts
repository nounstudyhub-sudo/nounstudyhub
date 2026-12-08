export type AiSummaryQuestion = {
  questionType: "MCQ" | "TF" | "FBQ";
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
  sourcePages: number[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeQuestionText(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function isAiSummaryResponse(value: unknown, count: number, validPages: ReadonlySet<number>): value is { questions: AiSummaryQuestion[] } {
  if (!isRecord(value) || !Array.isArray(value.questions) || value.questions.length !== count) return false;
  return value.questions.every((item) => {
    if (!isRecord(item) || !["MCQ", "TF", "FBQ"].includes(String(item.questionType))
      || typeof item.question !== "string" || !item.question.trim()
      || typeof item.explanation !== "string" || !item.explanation.trim()
      || !Array.isArray(item.sourcePages) || !item.sourcePages.length
      || !item.sourcePages.every((page) => typeof page === "number" && Number.isInteger(page) && validPages.has(page))) return false;
    const options = [item.optionA, item.optionB, item.optionC, item.optionD];
    if (!options.every((option) => typeof option === "string")) return false;
    if (item.questionType === "MCQ") {
      return options.every((option) => option.trim().length > 0)
        && new Set(options.map((option) => option.trim().toLowerCase())).size === 4
        && ["A", "B", "C", "D"].includes(String(item.correctAnswer));
    }
    if (item.questionType === "TF") {
      return item.optionA === "True" && item.optionB === "False" && item.optionC === "" && item.optionD === ""
        && ["A", "B"].includes(String(item.correctAnswer));
    }
    return options.every((option) => option === "") && typeof item.correctAnswer === "string" && Boolean(item.correctAnswer.trim());
  });
}

export function dedupeAiSummaryQuestions(questions: readonly AiSummaryQuestion[], existingQuestions: readonly string[]) {
  const seen = new Set(existingQuestions.map(normalizeQuestionText));
  return questions.filter((question) => {
    const normalized = normalizeQuestionText(question.question);
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}
