import assert from "node:assert/strict";
import test from "node:test";
import { formatOrdinalRank, getRankMilestone } from "./leaderboard-rank";

test("classifies first entry and rank improvements", () => {
  assert.equal(getRankMilestone(4, null), "STARTED");
  assert.equal(getRankMilestone(1, 3), "FIRST_PLACE");
  assert.equal(getRankMilestone(2, 5), "CLIMBED");
});

test("does not celebrate unchanged or dropped ranks", () => {
  assert.equal(getRankMilestone(3, 3), null);
  assert.equal(getRankMilestone(5, 3), null);
  assert.equal(getRankMilestone(0, null), null);
});

test("formats ordinal rank suffixes including teen ranks", () => {
  assert.equal(formatOrdinalRank(1), "1st");
  assert.equal(formatOrdinalRank(2), "2nd");
  assert.equal(formatOrdinalRank(3), "3rd");
  assert.equal(formatOrdinalRank(4), "4th");
  assert.equal(formatOrdinalRank(11), "11th");
  assert.equal(formatOrdinalRank(22), "22nd");
});
