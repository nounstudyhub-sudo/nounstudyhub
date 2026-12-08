import assert from "node:assert/strict";
import test from "node:test";
import { getFlagBadgeStatus } from "./flagged-question-status";

test("legacy and unknown statuses always fall back to Pending", () => {
  for (const status of [undefined, null, "", "raw_student_flag", "ready_for_approval", "unmapped"]) {
    assert.equal(getFlagBadgeStatus(status), "pending");
  }
});

test("stored resolution statuses map to distinct badges", () => {
  assert.equal(getFlagBadgeStatus("approved"), "approved");
  assert.equal(getFlagBadgeStatus("dismissed"), "dismissed");
  assert.equal(getFlagBadgeStatus("edited"), "edited");
  assert.equal(getFlagBadgeStatus("deleted"), "deleted");
  assert.equal(getFlagBadgeStatus("resolved", "AI_ANALYZED"), "approved");
  assert.equal(getFlagBadgeStatus("resolved", "RAW_FALLBACK"), "edited");
});
