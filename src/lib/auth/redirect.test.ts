import assert from "node:assert/strict";
import test from "node:test";
import { getSafeStudentRedirect, getStudentRedirect } from "./redirect";

test("accepts safe internal destinations and preserves query and hash", () => {
  assert.equal(getSafeStudentRedirect("/dashboard?tab=courses#saved"), "/dashboard?tab=courses#saved");
  assert.equal(getSafeStudentRedirect("/courses"), "/courses");
});

test("rejects root, auth pages, and external redirect forms", () => {
  for (const destination of [
    "/",
    "/login",
    "/login?next=/dashboard",
    "/signup/",
    "//example.com",
    "https://example.com",
    "/dashboard?return=https://example.com",
  ]) {
    assert.equal(getSafeStudentRedirect(destination), null, destination);
  }
  assert.equal(getStudentRedirect("/"), "/dashboard");
  assert.equal(getStudentRedirect(undefined), "/dashboard");
});
