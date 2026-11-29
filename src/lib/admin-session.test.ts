import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMIN_SESSION_DURATION_SECONDS,
  createAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/admin-session";

test("admin session token accepts a valid signature and rejects expiry", async () => {
  const secret = "local-test-secret";
  const now = 1_800_000_000_000;
  const token = await createAdminSessionToken(secret, now);

  assert.equal(await verifyAdminSessionToken(token, secret, now), true);
  assert.equal(
    await verifyAdminSessionToken(token, secret, now + ADMIN_SESSION_DURATION_SECONDS * 1000),
    false,
  );
});

test("admin session token rejects tampering, wrong secrets, and missing values", async () => {
  const secret = "local-test-secret";
  const token = await createAdminSessionToken(secret, 1_800_000_000_000);
  const [expiresAt, signature] = token.split(".");
  const lastSignatureCharacter = signature.at(-1) === "A" ? "B" : "A";
  const tamperedToken = `${expiresAt}.${signature.slice(0, -1)}${lastSignatureCharacter}`;

  assert.equal(await verifyAdminSessionToken(tamperedToken, secret, 1_800_000_000_000), false);
  assert.equal(await verifyAdminSessionToken(token, "wrong-secret", 1_800_000_000_000), false);
  assert.equal(await verifyAdminSessionToken(undefined, secret), false);
  assert.equal(await verifyAdminSessionToken(token, undefined), false);
});
