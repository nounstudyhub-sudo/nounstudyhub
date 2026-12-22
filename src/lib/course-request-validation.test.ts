import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canonicalCourseRequestCode,
  courseRequestCodePattern,
  courseRequestTitleMatches,
  isValidCourseRequest,
  isValidCourseRequestTitle,
  normalizeCourseRequestCode,
  normalizeCourseRequestTitle,
} from "./course-request-validation";

test("course request code normalization accepts the documented form and suffix", () => {
  assert.equal(normalizeCourseRequestCode(" eco 231_262 "), "ECO231_262");
  assert.equal(isValidCourseRequest("ECO231_262"), true);
  assert.equal(isValidCourseRequest("NOU107"), true);
  assert.equal(isValidCourseRequest("___"), false);
  assert.equal(isValidCourseRequest("EC"), false);
  assert.equal(isValidCourseRequest("ECO-231"), false);
  assert.equal(canonicalCourseRequestCode("ECO231_262"), "ECO231");
  assert.equal(courseRequestCodePattern("ECO231").test("ECO231_262"), true);
});

test("course request titles collapse whitespace, sanitize control characters, and compare loosely", () => {
  assert.equal(normalizeCourseRequestTitle("  Intro\tto  Economics\n"), "Intro to Economics");
  assert.equal(isValidCourseRequestTitle("Introduction to Economics"), true);
  assert.equal(isValidCourseRequestTitle("ab"), false);
  assert.equal(isValidCourseRequestTitle("a".repeat(121)), false);
  assert.equal(courseRequestTitleMatches("Introduction-to Economics", "Introduction to Economics"), true);
  assert.equal(courseRequestTitleMatches("Principles of Accounting", "Accounting"), true);
  assert.equal(courseRequestTitleMatches("Economics I", "Economics II"), false);
});
