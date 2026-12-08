import assert from "node:assert/strict";
import test from "node:test";
import {
  getDashboardQueryView,
  getStudentCourseHref,
  getStudentViewFromLocation,
  getStudentViewHref,
} from "./student-view-routing";

test("dashboard query views restore their selected section", () => {
  assert.equal(getDashboardQueryView("ai-chat"), "ai-chat");
  assert.equal(getStudentViewFromLocation("/dashboard", "ai-practice"), "ai-practice");
  assert.equal(getStudentViewFromLocation("/dashboard", null), "dashboard");
  assert.equal(getDashboardQueryView("unknown"), "dashboard");
});

test("student sections have refreshable URLs without retaining the GPA route", () => {
  assert.equal(getStudentViewHref("gpa-calculator"), "/gpa-calculator");
  assert.equal(getStudentViewHref("ai-chat"), "/dashboard?view=ai-chat");
});

test("route-backed sections restore from their own paths", () => {
  assert.equal(getStudentViewFromLocation("/gpa-calculator", null), "gpa-calculator");
  assert.equal(getStudentViewFromLocation("/courses/all", null), "courses");
  assert.equal(getStudentViewFromLocation("/dashboard/leaderboard", null), "leaderboard");
});

test("course detail URLs stay inside the authenticated Study Space route", () => {
  assert.equal(getStudentCourseHref("BFN203_262"), "/courses/all?course=BFN203_262");
  assert.equal(getStudentCourseHref("BFN 203"), "/courses/all?course=BFN%20203");
});
