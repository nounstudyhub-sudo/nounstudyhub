import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const TOKEN_LIFETIME_SECONDS = 5 * 60;

function getTokenSecret() {
  const secret = process.env.LEGACY_UPGRADE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Legacy upgrade signing requires LEGACY_UPGRADE_SECRET or SUPABASE_SERVICE_ROLE_KEY.");
  return secret;
}

function sign(payload: string) {
  return createHmac("sha256", getTokenSecret()).update(payload).digest("base64url");
}

export function createLegacyUpgradeToken(userId: string) {
  const payload = Buffer.from(JSON.stringify({
    userId,
    expiresAt: Math.floor(Date.now() / 1000) + TOKEN_LIFETIME_SECONDS,
    nonce: randomUUID(),
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyLegacyUpgradeToken(token: string) {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  let expectedSignature: string;
  try {
    expectedSignature = sign(payload);
  } catch {
    return null;
  }

  const actual = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: unknown;
      expiresAt?: unknown;
      nonce?: unknown;
    };
    if (
      typeof data.userId !== "string"
      || typeof data.expiresAt !== "number"
      || data.expiresAt <= Math.floor(Date.now() / 1000)
      || typeof data.nonce !== "string"
    ) return null;
    return data.userId;
  } catch {
    return null;
  }
}
