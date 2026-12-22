import assert from "node:assert/strict";
import test from "node:test";
import { signAdminUserCursor, verifyAdminUserCursor } from "./admin-users-cursor";

test("admin user cursors are encrypted and round-trip their paging values", () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = "test-only-admin-session-secret";
  try {
    const cursor = { id: "abcdef0123456789abcdef01", sortValue: "2026-12-21T00:00:00.000Z", sort: "newest" as const };
    const token = signAdminUserCursor(cursor);
    assert.equal(token.includes(cursor.id), false);
    assert.deepEqual(verifyAdminUserCursor(token, "newest"), cursor);
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = previousSecret;
  }
});

test("admin user cursors reject tampering and a mismatched sort", () => {
  const previousSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = "test-only-admin-session-secret";
  try {
    const token = signAdminUserCursor({
      id: "abcdef0123456789abcdef01",
      sortValue: "2026-12-21T00:00:00.000Z",
      sort: "newest",
    });
    const bytes = Buffer.from(token, "base64url");
    bytes[bytes.length - 1] ^= 1;
    assert.equal(verifyAdminUserCursor(bytes.toString("base64url"), "newest"), null);
    assert.equal(verifyAdminUserCursor(token, "oldest"), null);
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = previousSecret;
  }
});
