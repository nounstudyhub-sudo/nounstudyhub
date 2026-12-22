import assert from "node:assert/strict";
import test from "node:test";
import { buildAdminUserFilter, buildAdminUserSearchFilter, isAdminUserFilter, isAdminUserSort } from "./admin-users";

test("admin user search escapes regex input and ignores matriculation whitespace", () => {
  assert.deepEqual(buildAdminUserSearchFilter("A.* B"), {
    $or: [
      { username: { $regex: "A\\.\\* B", $options: "i" } },
      { email: { $regex: "A\\.\\* B", $options: "i" } },
      { matriculationNumber: { $regex: "A\\s*\\.\\s*\\*\\s*B", $options: "i" } },
    ],
  });
});

test("admin user filters combine safely with the student search filter", () => {
  const filter = buildAdminUserFilter("nOu 12", "new", new Date("2026-12-21T00:00:00.000Z"));
  assert.deepEqual(filter, {
    $and: [
      { role: { $nin: ["admin", "super_admin", "content_admin"] } },
      {
        $or: [
          { username: { $regex: "nOu 12", $options: "i" } },
          { email: { $regex: "nOu 12", $options: "i" } },
          { matriculationNumber: { $regex: "n\\s*O\\s*u\\s*1\\s*2", $options: "i" } },
        ],
      },
      { createdAt: { $gte: new Date("2026-12-14T00:00:00.000Z") } },
    ],
  });
});

test("admin user filter and sort values are allowlisted", () => {
  assert.equal(isAdminUserFilter("google"), true);
  assert.equal(isAdminUserFilter("delete"), false);
  assert.equal(isAdminUserSort("oldest"), true);
  assert.equal(isAdminUserSort("last-active"), false);
});
