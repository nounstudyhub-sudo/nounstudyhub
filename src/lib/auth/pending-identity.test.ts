import assert from "node:assert/strict";
import test from "node:test";
import { createPendingIdentityToken, verifyPendingIdentityToken } from "./pending-identity";

test("verifies signed Google onboarding identity and rejects tampered tokens", () => {
  const previousSecret = process.env.PENDING_IDENTITY_SECRET;
  process.env.PENDING_IDENTITY_SECRET = "test-pending-identity-secret-with-at-least-32-characters";
  try {
    const token = createPendingIdentityToken({
      kind: "google",
      email: "student@example.com",
      supabaseUserId: "google-user-id",
    });
    const verified = verifyPendingIdentityToken(token);
    assert.ok(verified);
    assert.equal(verified.kind, "google");
    assert.equal(verified.email, "student@example.com");
    assert.equal(verified.supabaseUserId, "google-user-id");
    assert.ok(verified.expiresAt > Date.now());

    const [payload, signature] = token.split(".");
    const tampered = `${payload}.${signature.slice(0, -1)}${signature.endsWith("a") ? "b" : "a"}`;
    assert.equal(verifyPendingIdentityToken(tampered), null);
    assert.equal(verifyPendingIdentityToken(undefined), null);
  } finally {
    if (previousSecret === undefined) delete process.env.PENDING_IDENTITY_SECRET;
    else process.env.PENDING_IDENTITY_SECRET = previousSecret;
  }
});
