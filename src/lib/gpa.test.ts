import assert from "node:assert/strict";
import test from "node:test";
import { calculateGpaTotals, formatGpa, formatGpaChange, getAcademicStanding, GpaInputError, gradeForScore, normalizeGpaCourses } from "./gpa";

test("uses score ranges before rounding", () => {
  assert.equal(gradeForScore("69.5")?.grade, "B");
  assert.equal(gradeForScore("69.99")?.grade, "B");
  assert.equal(gradeForScore("70")?.grade, "A");
  assert.equal(gradeForScore("44.9")?.grade, "E");
  assert.equal(gradeForScore("39.9")?.grade, "F");
  assert.equal(gradeForScore("101"), null);
});

test("calculates and rounds GPAs with integer half-up arithmetic", () => {
  const semester = calculateGpaTotals([
    { credit_unit: 3, grade_point: 5 },
    { credit_unit: 3, grade_point: 4 },
    { credit_unit: 2, grade_point: 3 },
  ]);
  assert.deepEqual(semester, { credits: 8, points: 33 });
  assert.equal(formatGpa(33, 8), "4.13");
  assert.equal(formatGpa(220, 58), "3.79");
  assert.equal(formatGpaChange(253, 66, 220, 58), "+0.04");
});

test("assigns standing by unrounded cumulative GPA", () => {
  assert.equal(getAcademicStanding(220, 58), "Second Class Upper");
  assert.equal(getAcademicStanding(0, 0), "No standing yet");
});

test("rejects duplicate courses, out-of-range scores, and empty semesters", () => {
  const course = { course_code: "STT205", course_title: "Statistics", credit_unit: "3", score: "72" };
  assert.throws(() => normalizeGpaCourses([course, { ...course, course_code: "stt205" }]), GpaInputError);
  assert.throws(() => normalizeGpaCourses([{ ...course, score: "101" }]), GpaInputError);
  assert.throws(() => normalizeGpaCourses([]), GpaInputError);
});

test("accepts a free-form course title as its own course code", () => {
  const title = "Introduction to a course not in the catalog";
  assert.deepEqual(normalizeGpaCourses([{
    course_code: title.toUpperCase(),
    course_title: title,
    credit_unit: "3",
    score: "72",
  }]), [{
    course_code: title.toUpperCase(),
    course_title: title,
    credit_unit: 3,
    score: 72,
    grade: "A",
    grade_point: 5,
  }]);
});
