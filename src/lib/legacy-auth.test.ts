import assert from "node:assert/strict";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { createLegacyUpgradeToken, verifyLegacyUpgradeToken } from "@/lib/legacy-upgrade-token";

test("legacy password verification supports current scrypt and bcrypt hashes", async () => {
  const password = "legacy-student-password";
  const scryptHash = hashPassword(password);
  const bcryptHash = await bcrypt.hash(password, 4);

  assert.equal(await verifyPassword(password, scryptHash), true);
  assert.equal(await verifyPassword("wrong-password", scryptHash), false);
  assert.equal(await verifyPassword(password, bcryptHash), true);
  assert.equal(await verifyPassword("wrong-password", bcryptHash), false);
  assert.equal(await verifyPassword(password, "malformed-hash"), false);
});

test("legacy upgrade tokens validate signatures and reject tampering", () => {
  const previousSecret = process.env.LEGACY_UPGRADE_SECRET;
  process.env.LEGACY_UPGRADE_SECRET = "test-only-signing-secret";
  try {
    const token = createLegacyUpgradeToken("507f1f77bcf86cd799439011");
    assert.equal(verifyLegacyUpgradeToken(token), "507f1f77bcf86cd799439011");
    assert.equal(verifyLegacyUpgradeToken(`${token}x`), null);
    assert.equal(verifyLegacyUpgradeToken("not-a-token"), null);
  } finally {
    if (previousSecret === undefined) delete process.env.LEGACY_UPGRADE_SECRET;
    else process.env.LEGACY_UPGRADE_SECRET = previousSecret;
  }
});
