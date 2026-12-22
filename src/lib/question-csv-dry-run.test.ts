import assert from "node:assert/strict";
import test from "node:test";
import { QUESTION_CSV_HEADERS, stringifyQuestionCsv } from "@/lib/question-csv";
import { analyzeQuestionCsvDryRun } from "@/lib/question-csv-dry-run";

const firstQuestion = [
  "Which city is the capital of Nigeria?",
  "MCQ",
  "Lagos",
  "Abuja",
  "Kano",
  "Ibadan",
  "B",
  "Abuja is the capital.",
];

function csv(rows: string[][]) {
  return stringifyQuestionCsv([QUESTION_CSV_HEADERS, ...rows]);
}

test("dry run separates ready rows, invalid rows, and existing or in-file duplicates", () => {
  const result = analyzeQuestionCsvDryRun(csv([
    firstQuestion,
    [...firstQuestion],
    ["Which city is the capital of Nigeria?", "MCQ", "Lagos", "Abuja", "Kano", "Ibadan", "B", "Duplicate in file."],
    ["", "MCQ", "one", "two", "three", "four", "A", "Missing stem."],
  ]), [{
    question: " WHICH CITY IS THE CAPITAL OF NIGERIA?! ",
    questionType: "MCQ",
    optionA: "Lagos",
    optionB: "Abuja",
    optionC: "Kano",
    optionD: "Ibadan",
    correctAnswer: "B",
  }]);

  assert.deepEqual(result.totals, { rows: 4, ready: 0, needsFixing: 1, duplicates: 3 });
  assert.equal(result.problems.find((problem) => problem.row === 4)?.row, 4);
  assert.equal(result.problemRows.length, 1);
});

test("dry run rejects a non-canonical header without accepting rows", () => {
  const result = analyzeQuestionCsvDryRun(stringifyQuestionCsv([
    ["Question", "Option_A", "Option_B", "Option_C", "Option_D", "Correct_Answer", "Explanation"],
    firstQuestion,
  ]));

  assert.equal(result.totals.ready, 0);
  assert.equal(result.problems[0].row, 0);
  assert.match(result.problems[0].message, /header must be exactly/i);
});

test("dry run caps CSV question rows at 2,000", () => {
  const rows = Array.from({ length: 2_001 }, (_, index) => [
    `Question ${index + 1}`,
    "MCQ",
    "A",
    "B",
    "C",
    "D",
    "A",
    "Explanation",
  ]);
  const result = analyzeQuestionCsvDryRun(csv(rows));

  assert.equal(result.totals.rows, 2_001);
  assert.equal(result.totals.ready, 0);
  assert.equal(result.problems[0].row, 0);
  assert.match(result.problems[0].message, /2,000/);
});
