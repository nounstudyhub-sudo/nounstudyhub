import assert from "node:assert/strict";
import test from "node:test";
import { dedupeAiSummaryQuestions, isAiSummaryResponse } from "./ai-summary-questions";

const validQuestion = {
  questionType: "MCQ" as const,
  question: "Which concept describes limited resources?",
  optionA: "Scarcity",
  optionB: "Inflation",
  optionC: "Liquidity",
  optionD: "Solvency",
  correctAnswer: "A",
  explanation: "Scarcity occurs when resources are limited relative to wants.",
  sourcePages: [3],
};

test("validates question count, choices, and source pages", () => {
  assert.equal(isAiSummaryResponse({ questions: [validQuestion] }, 1, new Set([3])), true);
  assert.equal(isAiSummaryResponse({ questions: [validQuestion] }, 2, new Set([3])), false);
  assert.equal(isAiSummaryResponse({ questions: [{ ...validQuestion, sourcePages: [99] }] }, 1, new Set([3])), false);
});

test("deduplicates generated questions", () => {
  const secondQuestion = { ...validQuestion, question: "What is opportunity cost?" };
  const unique = dedupeAiSummaryQuestions([validQuestion, secondQuestion], ["Which concept describes limited resources?"]);
  assert.deepEqual(unique.map((question) => question.question), ["What is opportunity cost?"]);
});
