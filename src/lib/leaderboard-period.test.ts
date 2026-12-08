import assert from "node:assert/strict";
import test from "node:test";
import { getLeaderboardPeriodRange, normalizeLeaderboardPeriod } from "./leaderboard-period";

test("last 30 days uses Lagos day boundaries and ends at now", () => {
  const now = new Date("2026-12-02T12:00:00.000Z");
  const range = getLeaderboardPeriodRange("last30", now);

  assert.equal(range.start.toISOString(), "2026-11-02T23:00:00.000Z");
  assert.equal(range.end, now);
  assert.equal(range.label, "3 Nov – 2 Dec 2026");
});

test("previous 30 days ends immediately before the current window", () => {
  const now = new Date("2026-12-02T12:00:00.000Z");
  const range = getLeaderboardPeriodRange("prev30", now);

  assert.equal(range.start.toISOString(), "2026-10-03T23:00:00.000Z");
  assert.equal(range.end.toISOString(), "2026-11-02T23:00:00.000Z");
  assert.equal(range.endExclusive, true);
  assert.equal(range.label, "4 Oct – 2 Nov 2026");
});

test("calendar month aliases continue to map to their rolling-period equivalents", () => {
  assert.equal(normalizeLeaderboardPeriod("this-month"), "last30");
  assert.equal(normalizeLeaderboardPeriod("this_month"), "last30");
  assert.equal(normalizeLeaderboardPeriod("last-month"), "prev30");
  assert.equal(normalizeLeaderboardPeriod("last_month"), "prev30");
  assert.equal(normalizeLeaderboardPeriod("prev30"), "prev30");
  assert.equal(normalizeLeaderboardPeriod(undefined), "last30");
});
